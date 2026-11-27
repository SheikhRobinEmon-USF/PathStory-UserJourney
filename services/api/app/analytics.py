"""Deterministic reports over UTC event-time windows."""

from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from .db import iso
from .ingest import PLAN

Name = Literal[
    "product_viewed",
    "add_to_cart",
    "checkout_started",
    "purchase_completed",
    "shipping_viewed",
    "page_viewed",
    "app_opened",
    "signup_started",
    "signup_completed",
]
DEFAULT_STEPS = ["product_viewed", "add_to_cart", "checkout_started", "purchase_completed"]
DAY = 86400
GAP = 30 * 60
DEMO_START = datetime(2026, 11, 1, tzinfo=UTC)
DEMO_END = datetime(2026, 11, 15, tzinfo=UTC)


class Window(BaseModel):
    model_config = ConfigDict(extra="forbid")
    start: AwareDatetime
    end: AwareDatetime

    @model_validator(mode="after")
    def bounded(self):
        if self.start >= self.end or self.end - self.start > timedelta(days=93):
            raise ValueError("Report window must span more than 0 and at most 93 days")
        return self

    def record(self):
        return self.model_dump(mode="json") | {"start": iso(self.start), "end": iso(self.end)}


class FunnelQuery(Window):
    steps: list[Name] = Field(min_length=2, max_length=6)
    minutes: int = Field(ge=1, le=1440, strict=True)
    entity: Literal["session", "visitor"]
    segment: Literal["all", "furniture", "lighting", "textiles"]

    @model_validator(mode="after")
    def valid_segment(self):
        if self.segment != "all" and "category" not in PLAN["events"][self.steps[0]]["properties"]:
            raise ValueError("A category filter requires a category-bearing first step")
        return self


class PathQuery(Window):
    anchor: Name
    direction: Literal["before", "after"]
    depth: int = Field(ge=1, le=4, strict=True)
    minimum: int = Field(ge=5, le=100, strict=True)


class RetentionQuery(Window):
    cohort: Name
    returning: Name
    interval: Literal["day", "week"]


def time(event):
    return event["_occurred"]


def prepare(events):
    return [
        {**event, "_occurred": datetime.fromisoformat(event["occurred_at"]).timestamp()} for event in events
    ]


def visitor_groups(events):
    by_visitor = defaultdict(list)
    for event in events:
        by_visitor[event["anonymous_id"]].append(event)
    for items in by_visitor.values():
        yield sorted(items, key=lambda event: (time(event), event["event_id"]))


def sessions(events):
    for group in visitor_groups(events):
        current = []
        last = float("-inf")
        for event in group:
            timestamp = time(event)
            if timestamp - last >= GAP and current:
                yield current
                current = []
            current.append(event)
            last = timestamp
        if current:
            yield current


def funnel(events, query, minimum, project_id):
    start, end = query.start.timestamp(), query.end.timestamp()
    duration = query.minutes * 60
    counts = [0] * len(query.steps)
    immature = 0
    inputs = [event for event in events if time(event) < end]
    for group in sessions(inputs) if query.entity == "session" else visitor_groups(inputs):
        best = 0
        recent = False
        for first, event in enumerate(group):
            stamp = time(event)
            if stamp < start or event["event_name"] != query.steps[0]:
                continue
            if query.segment != "all" and event["properties"].get("category") != query.segment:
                continue
            if stamp + duration >= end:
                recent = True
                continue
            reached = 1
            for following in range(first + 1, len(group)):
                candidate = group[following]
                if time(candidate) > stamp + duration:
                    break
                if candidate["event_name"] == query.steps[reached]:
                    reached += 1
                    if reached == len(query.steps):
                        break
            best = max(best, reached)
            if best == len(query.steps):
                break
        if not best and recent:
            immature += 1
        for index in range(best):
            counts[index] += 1
    scoped = [event for event in inputs if time(event) >= start]
    return funnel_result(
        counts,
        immature,
        len(scoped),
        max((event["received_at"] for event in scoped), default=None),
        query,
        minimum,
        project_id,
    )


def funnel_result(counts, immature, source_count, watermark, query, minimum, project_id):
    suppressed = counts[0] < minimum
    eligible, completed = (None, None) if suppressed else (counts[0], counts[-1])
    canonical = "|".join(
        [
            project_id,
            iso(query.start),
            iso(query.end),
            query.entity,
            str(query.minutes),
            query.segment,
            *query.steps,
        ]
    )
    checksum = 2166136261
    for char in canonical:
        checksum = ((checksum ^ ord(char)) * 16777619) & 0xFFFFFFFF
    fact = {
        "id": f"funnel-{checksum:08x}",
        "project_id": project_id,
        "query": query.record(),
        "query_version": "funnel-v1",
        "source_watermark": None if suppressed else watermark,
        "source_event_count": None if suppressed else source_count,
        "eligible": eligible,
        "completed": completed,
        "conversion_rate": completed / eligible if eligible else None,
        "caveats": [
            f"Starts with {query.minutes} minutes of follow-up ending before the report cutoff are eligible.",
            "Late arrivals can change counts. Sequence alone cannot establish cause.",
        ]
        + ([f"Counts hidden below {minimum} eligible {query.entity}s."] if suppressed else []),
    }
    return {
        "counts": [None] * len(counts) if suppressed else counts,
        "immature": None if suppressed or 0 < immature < minimum else immature,
        "suppressed": suppressed,
        "fact": fact,
    }


def paths(events, query, minimum):
    start, end = query.start.timestamp(), query.end.timestamp()
    anchors = 0
    counts = Counter()
    for group in sessions(event for event in events if time(event) < end):
        names = [
            event["event_name"]
            for event in group
            if time(event) >= start and event["event_name"] != "page_viewed"
        ]
        if query.direction == "before":
            names.reverse()
        if query.anchor not in names:
            continue
        anchors += 1
        index = names.index(query.anchor)
        for level in range(min(query.depth, len(names) - index - 1)):
            counts[level, names[index + level], names[index + level + 1]] += 1
    if anchors < minimum:
        return {"anchored": None, "edges": [], "withheld": True}
    threshold = max(minimum, query.minimum)
    other = Counter()
    edges = []
    for (level, source, target), count in counts.items():
        if count >= threshold:
            edges.append({"level": level, "from": source, "to": target, "count": count})
        else:
            other[level, source] += count
    edges += [
        {"level": level, "from": source, "to": "Other", "count": count}
        for (level, source), count in other.items()
        if count >= threshold
    ]
    edges.sort(key=lambda edge: (edge["level"], -edge["count"], edge["from"], edge["to"]))
    return {
        "anchored": anchors,
        "edges": edges,
        "withheld": any(count < threshold for count in other.values()),
    }


def retention(events, query, minimum):
    start, end = query.start.timestamp(), query.end.timestamp()
    buckets = 4 if query.interval == "week" else 7
    span = DAY * (7 if query.interval == "week" else 1)
    epoch = 4 * DAY if query.interval == "week" else 0

    def interval(value):
        return int((value - epoch) // span * span + epoch)

    cohorts = defaultdict(lambda: [0] * (buckets + 1))
    for group in visitor_groups(event for event in events if time(event) < end):
        first = next((event for event in group if event["event_name"] == query.cohort), None)
        if not first or time(first) < start:
            continue
        day = interval(time(first))
        cohorts[day][0] += 1
        returns = {
            (interval(time(event)) - day) // span for event in group if event["event_name"] == query.returning
        }
        for bucket in returns:
            if 0 < bucket <= buckets:
                cohorts[day][bucket] += 1
    return [
        {
            "date": datetime.fromtimestamp(day, UTC).date().isoformat(),
            "size": row[0] if row[0] >= minimum else None,
            "counts": [
                count if row[0] >= minimum and day + (index + 1) * span <= end else None
                for index, count in enumerate(row[1:], 1)
            ],
        }
        for day, row in sorted(cohorts.items())
    ]
