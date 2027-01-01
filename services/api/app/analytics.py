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
EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
MILLISECOND = timedelta(milliseconds=1)
MINUTE_MS, HOUR_MS, DAY_MS = 60_000, 3_600_000, 86_400_000
HISTOGRAM_BOUNDS_MS = [
    5 * MINUTE_MS, 30 * MINUTE_MS, HOUR_MS, 6 * HOUR_MS, DAY_MS, 3 * DAY_MS, 7 * DAY_MS, 14 * DAY_MS, 30 * DAY_MS
]
CATEGORY_EVENTS = ("product_viewed", "add_to_cart")
# Lowercase forms of eventLabels in packages/analytics so caveat text matches the browser engine.
LABELS = {
    "product_viewed": "product viewed",
    "add_to_cart": "added to cart",
    "checkout_started": "checkout started",
    "purchase_completed": "purchase completed",
    "shipping_viewed": "shipping viewed",
    "page_viewed": "page viewed",
    "app_opened": "app opened",
    "signup_started": "signup started",
    "signup_completed": "signup completed",
}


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


class ActivationQuery(Window):
    start_event: Name
    activation_event: Name
    hours: int = Field(ge=1, le=720, strict=True)
    segments: list[Literal["furniture", "lighting", "textiles"]] = Field(default_factory=list, max_length=2)

    @model_validator(mode="after")
    def valid_definition(self):
        if self.start_event == self.activation_event:
            raise ValueError("Choose different start and activation events")
        if self.segments and (len(set(self.segments)) != 2 or self.start_event not in CATEGORY_EVENTS):
            raise ValueError("A comparison requires two different categories and a category-bearing start event")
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


def milliseconds(value):
    """Whole milliseconds since the epoch, truncated the same way browsers parse timestamps."""
    return (value - EPOCH) // MILLISECOND


def event_ms(event):
    return milliseconds(datetime.fromisoformat(event["occurred_at"]))


def activation_entries(events, query):
    """Return (category, immature, duration_ms) for each visitor whose first known start is in the window."""
    start, end = milliseconds(query.start), milliseconds(query.end)
    window = query.hours * HOUR_MS
    by_visitor = defaultdict(list)
    for event in events:
        stamp = event_ms(event)
        if stamp < end:
            by_visitor[event["anonymous_id"]].append((stamp, event["event_id"], event))
    entries = []
    for group in by_visitor.values():
        group.sort(key=lambda item: (item[0], item[1]))
        first = next((index for index, item in enumerate(group) if item[2]["event_name"] == query.start_event), None)
        if first is None:
            continue
        entered, _, entry = group[first]
        if entered < start:
            continue
        category = entry["properties"].get("category")
        if entered + window >= end:
            entries.append((category, True, None))
            continue
        elapsed = None
        for stamp, _, candidate in group[first + 1 :]:
            if stamp > entered + window:
                break
            if candidate["event_name"] == query.activation_event:
                elapsed = stamp - entered
                break
        entries.append((category, False, elapsed))
    return Counter(entries)


def nearest_rank(ordered, percent):
    return ordered[(percent * len(ordered) + 99) // 100 - 1] if ordered else None


def activation_summary(entries, minimum):
    mature = sum(count for (_, immature, _), count in entries.items() if not immature)
    durations = sorted(
        duration
        for (_, immature, duration), count in entries.items()
        if not immature and duration is not None
        for _ in range(count)
    )
    if mature < minimum:
        empty = dict.fromkeys(
            ("eligible", "activated", "not_activated", "activation_rate", "median_ms", "p90_ms")
        )
        return empty, [], False
    timing = len(durations) >= minimum
    return (
        {
            "eligible": mature,
            "activated": len(durations),
            "not_activated": mature - len(durations),
            "activation_rate": len(durations) / mature,
            "median_ms": nearest_rank(durations, 50) if timing else None,
            "p90_ms": nearest_rank(durations, 90) if timing else None,
        },
        durations,
        timing,
    )


def activation_result(entries, source_count, watermark, query, minimum, project_id):
    """Thresholded aggregate report. Mirrors activationResult in packages/analytics."""
    overall, durations, timing = activation_summary(entries, minimum)
    suppressed = overall["eligible"] is None
    histogram = None
    if timing:
        window = query.hours * HOUR_MS
        bounds = [bound for bound in HISTOGRAM_BOUNDS_MS if bound < window] + [window]
        histogram = [{"upper_ms": upper, "count": 0} for upper in bounds]
        for value in durations:
            histogram[next(index for index, upper in enumerate(bounds) if value <= upper)]["count"] += 1
    immature = sum(count for (_, is_immature, _), count in entries.items() if is_immature)

    comparison = None
    status = "withheld" if query.segments else "off"
    if not suppressed and len(query.segments) == 2:
        parts = [
            {
                "segment": segment,
                **activation_summary(
                    Counter({key: count for key, count in entries.items() if key[0] == segment}), minimum
                )[0],
            }
            for segment in query.segments
        ]
        remainder = overall["eligible"] - sum(part["eligible"] or 0 for part in parts)
        # Withhold the pair when either side, or the entries outside it, could be derived below the threshold.
        if all(part["eligible"] is not None for part in parts) and (remainder == 0 or remainder >= minimum):
            comparison, status = parts, "shown"

    canonical = "|".join(
        [
            "activation",
            project_id,
            iso(query.start),
            iso(query.end),
            query.start_event,
            query.activation_event,
            str(query.hours),
            *query.segments,
        ]
    )
    checksum = 2166136261
    for char in canonical:
        checksum = ((checksum ^ ord(char)) * 16777619) & 0xFFFFFFFF
    return {
        "overall": overall | {"histogram": histogram},
        "suppressed": suppressed,
        "comparison": comparison,
        "comparison_status": status,
        "immature": None if suppressed or 0 < immature < minimum else immature,
        "fact": {
            "id": f"activation-{checksum:08x}",
            "project_id": project_id,
            "query": query.record(),
            "query_version": "activation-v1",
            "percentile_method": "nearest-rank",
            "source_watermark": None if suppressed else watermark,
            "source_event_count": None if suppressed else source_count,
            **overall,
            "caveats": [
                (
                    f"Visitors enter on their first known {LABELS[query.start_event]} event. "
                    f"Entries need {query.hours} hours of follow-up before the report cutoff."
                ),
                (
                    f"Timing uses the first {LABELS[query.activation_event]} event after entry. The deadline is "
                    "inclusive. Percentiles use the nearest-rank method among activated visitors."
                ),
                "Late arrivals and deletions can change counts. Elapsed time alone cannot establish cause.",
            ]
            + (
                [f"Counts hidden below {minimum} eligible visitors."]
                if suppressed
                else []
                if timing
                else [f"Timing hidden below {minimum} activated visitors."]
            ),
        },
    }


def activation(events, query, minimum, project_id):
    start, end = milliseconds(query.start), milliseconds(query.end)
    scoped = [event for event in events if start <= event_ms(event) < end]
    return activation_result(
        activation_entries(events, query),
        len(scoped),
        max((event["received_at"] for event in scoped), default=None),
        query,
        minimum,
        project_id,
    )


class ReleaseQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    release: str = Field(pattern=r"^[A-Za-z0-9._-]{1,64}$")
    deployed_at: AwareDatetime
    days: int = Field(ge=1, le=45, strict=True)
    start_event: Name
    activation_event: Name
    hours: int = Field(ge=1, le=720, strict=True)

    @model_validator(mode="after")
    def valid_definition(self):
        if self.start_event == self.activation_event:
            raise ValueError("Choose different start and activation events")
        if self.hours >= self.days * 24:
            raise ValueError("The completion window must be shorter than each comparison window")
        return self

    def record(self):
        return self.model_dump(mode="json") | {"deployed_at": iso(self.deployed_at)}


def release_windows(query):
    """Equal-length windows before and after the deployment. The deployment instant belongs to the later window."""
    span = timedelta(days=query.days)
    base = {"start_event": query.start_event, "activation_event": query.activation_event, "hours": query.hours}
    return (
        ActivationQuery(start=query.deployed_at - span, end=query.deployed_at, **base),
        ActivationQuery(start=query.deployed_at, end=query.deployed_at + span, **base),
    )


def release_window(report, window):
    summary = {key: value for key, value in report["overall"].items() if key != "histogram"}
    return {
        "start": iso(window.start),
        "end": iso(window.end),
        "suppressed": report["suppressed"],
        **summary,
        "immature": report["immature"],
        "source_event_count": report["fact"]["source_event_count"],
    }


def release_result(query, pre, post, minimum, project_id):
    """Combine two activation reports. Mirrors releaseResult in packages/analytics."""
    before, after = release_windows(query)
    if pre is None or post is None:
        status = "collecting"
    elif pre["suppressed"] or post["suppressed"]:
        status = "insufficient"
    else:
        status = "compared"
    compared = status == "compared"
    difference = post["overall"]["activation_rate"] - pre["overall"]["activation_rate"] if compared else None
    watermarks = [r["fact"]["source_watermark"] for r in (pre, post) if r and r["fact"]["source_watermark"]]
    canonical = "|".join(
        [
            "release",
            project_id,
            query.release,
            iso(query.deployed_at),
            str(query.days),
            query.start_event,
            query.activation_event,
            str(query.hours),
        ]
    )
    checksum = 2166136261
    for char in canonical:
        checksum = ((checksum ^ ord(char)) * 16777619) & 0xFFFFFFFF
    return {
        "status": status,
        "difference": difference,
        "pre": release_window(pre, before) if pre else None,
        "post": release_window(post, after) if post else None,
        "fact": {
            "id": f"release-{checksum:08x}",
            "project_id": project_id,
            "query": query.record(),
            "query_version": "release-v1",
            "status": status,
            "difference": difference,
            "source_watermark": max(watermarks) if compared and watermarks else None,
            "source_event_count": (
                pre["fact"]["source_event_count"] + post["fact"]["source_event_count"] if compared else None
            ),
            "caveats": [
                (
                    f"Each window is {query.days} days. A visitor enters the window containing their first known "
                    f"{LABELS[query.start_event]} event, so a visitor counted before the release is never counted "
                    "after it."
                ),
                (
                    f"Entries need {query.hours} hours of follow-up inside their own window; later entries are "
                    "excluded as still in window."
                ),
                (
                    "The difference is descriptive. Seasonality, traffic mix and other changes can move the metric, "
                    "so it does not show that the release caused the change."
                ),
            ]
            + (["The post-release window has not ended at the report cutoff."] if status == "collecting" else [])
            + ([f"A window with fewer than {minimum} eligible visitors is hidden."] if status == "insufficient" else []),
        },
    }


def release_comparison(run, query, cutoff, minimum, project_id):
    """Run `run(activation_query)` for each window that has ended by the cutoff and combine the results."""
    before, after = release_windows(query)
    pre = run(before) if before.end <= cutoff else None
    post = run(after) if pre is not None and after.end <= cutoff else None
    return release_result(query, pre, post, minimum, project_id)
