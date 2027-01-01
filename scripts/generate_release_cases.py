"""Generate the release comparison fixture shared by the browser, Python and PostgreSQL tests.

Each fictional visitor declares when it first viewed a product and, if it purchased, how many minutes later.
The expected result for every case is calculated from those declarations, not by running an engine.
All events fall within one week so the collector's seven-day late-arrival limit accepts them.
"""

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
T0 = datetime(2026, 12, 1, tzinfo=UTC)
CLOCK = datetime(2026, 12, 8, 0, 5, tzinfo=UTC)
HOUR_MS = 3_600_000
MINIMUM = 5
START_EVENT, ACTIVATION_EVENT = "product_viewed", "purchase_completed"


def stamp(value):
    return value.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def parse(text):
    return datetime.fromisoformat(text)


class Builder:
    def __init__(self):
        self.events = []
        self.visitors = []

    def event(self, visitor, name, occurred):
        properties = (
            {"product_id": "p-12", "category": "furniture"}
            if name == "product_viewed"
            else {"cart_count": 1, "amount_band": "50-99"}
        )
        self.events.append(
            {
                "schema_version": "1.0",
                "event_id": f"5e1e0000-0000-4000-8000-{len(self.events) + 1:012x}",
                "project_id": "demo-store",
                "anonymous_id": f"anon-rel-{visitor}",
                "session_id": f"session-rel-{visitor}",
                "event_name": name,
                "occurred_at": stamp(occurred),
                "properties": properties,
                "consent_category": "analytics",
            }
        )

    def visitor(self, key, first, minutes=None, repeat=False, duplicate=False, earlier_purchase=False):
        """Declare a visitor: its first product view and the minutes until its first purchase after it."""
        if earlier_purchase:
            # A purchase before the entry never counts as activation.
            self.event(key, ACTIVATION_EVENT, first - timedelta(minutes=60))
        self.event(key, START_EVENT, first)
        if repeat:
            # A later view, often in the next window, does not create a second entry.
            self.event(key, START_EVENT, first + timedelta(days=1))
        if minutes is not None:
            self.event(key, ACTIVATION_EVENT, first + timedelta(minutes=minutes))
            if duplicate:
                self.event(key, ACTIVATION_EVENT, first + timedelta(minutes=minutes + 20))
        self.visitors.append({"visitor": f"anon-rel-{key}", "first_start": stamp(first), "minutes": minutes})


def build():
    b = Builder()
    for index in range(60):
        first = T0 + timedelta(hours=2) + timedelta(minutes=160 * index)
        # Later visitors purchase more often, so windows on either side of a release differ.
        declines = index % 3 == 0 if index >= 30 else index % 3 == 0 or index % 5 == 1
        minutes = None if declines else 10 + (index * 37) % 600
        b.visitor(
            f"v{index:02d}",
            first,
            minutes,
            repeat=index % 7 == 2 and index < 50,
            duplicate=minutes is not None and index % 8 == 3,
            earlier_purchase=index % 9 == 4 and index > 0,
        )
    # Entries on either side of the Dec 4 release boundary. The release instant belongs to the later window.
    release = datetime(2026, 12, 4, tzinfo=UTC)
    b.visitor("at-release", release, 30)
    b.visitor("before-release", release - timedelta(milliseconds=1), 30)
    # A purchase exactly six hours after entry meets a six-hour deadline.
    b.visitor("deadline", datetime(2026, 12, 2, 7, tzinfo=UTC), 360)
    assert all(T0 <= parse(e["occurred_at"]) < CLOCK for e in b.events), "events must be collectable at CLOCK"
    return b


CASES = [
    # (name, deployed_at, days, hours, activation_event, cutoff)
    ("three days each side, one day to purchase", "2026-12-04T00:00", 3, 24, ACTIVATION_EVENT, None),
    ("three days each side, six hours to purchase", "2026-12-04T00:00", 3, 6, ACTIVATION_EVENT, None),
    ("two days each side", "2026-12-04T00:00", 2, 12, ACTIVATION_EVENT, None),
    ("one day each side", "2026-12-04T00:00", 1, 6, ACTIVATION_EVENT, None),
    ("one day each side with a long completion window", "2026-12-04T00:00", 1, 12, ACTIVATION_EVENT, None),
    ("release at midday", "2026-12-04T12:00", 3, 24, ACTIVATION_EVENT, None),
    ("earlier release", "2026-12-03T00:00", 2, 24, ACTIVATION_EVENT, None),
    ("later release", "2026-12-05T00:00", 2, 24, ACTIVATION_EVENT, None),
    ("one-hour completion window", "2026-12-05T00:00", 3, 1, ACTIVATION_EVENT, None),
    ("short windows late in the week", "2026-12-06T00:00", 1, 1, ACTIVATION_EVENT, None),
    ("post-release window still open", "2026-12-04T00:00", 3, 24, ACTIVATION_EVENT, "2026-12-06T00:00"),
    ("cutoff exactly at the end of the post-release window", "2026-12-04T00:00", 1, 6, ACTIVATION_EVENT,
     "2026-12-05T00:00"),
    ("cutoff one millisecond before the end", "2026-12-04T00:00", 1, 6, ACTIVATION_EVENT,
     "2026-12-04T23:59:59.999"),
    ("activation event that never occurs", "2026-12-04T00:00", 3, 24, "signup_completed", None),
    ("pre-release window at the start of the data", "2026-12-02T00:00", 1, 20, ACTIVATION_EVENT, None),
    ("post-release window past the end of the data", "2026-12-07T00:00", 1, 6, ACTIVATION_EVENT, None),
    ("half-day offset", "2026-12-03T12:00", 1, 12, ACTIVATION_EVENT, None),
    ("two days after a midday release", "2026-12-05T12:00", 2, 6, ACTIVATION_EVENT, None),
    ("collecting after a late release", "2026-12-06T12:00", 1, 12, ACTIVATION_EVENT, "2026-12-07T00:00"),
    ("six-hour deadline met exactly", "2026-12-03T00:00", 2, 6, ACTIVATION_EVENT, None),
]


def window_result(b, start, end, hours, activation_event):
    """Summarize one window from the declared visitors, following the metric definition in ARCHITECTURE.md."""
    horizon = timedelta(hours=hours)
    entries = [v for v in b.visitors if start <= parse(v["first_start"]) < end]
    mature = [v for v in entries if parse(v["first_start"]) + horizon < end]
    immature = len(entries) - len(mature)
    activated = sorted(
        v["minutes"] * 60_000
        for v in mature
        if activation_event == ACTIVATION_EVENT and v["minutes"] is not None and v["minutes"] * 60_000 <= hours * HOUR_MS
    )
    result = {"start": stamp(start), "end": stamp(end)}
    if len(mature) < MINIMUM:
        return result | {"suppressed": True, "eligible": None, "activated": None, "not_activated": None,
                         "activation_rate": None, "median_ms": None, "p90_ms": None, "immature": None,
                         "source_event_count": None}
    timing = len(activated) >= MINIMUM
    rank = lambda percent: activated[-(-percent * len(activated) // 100) - 1]
    return result | {
        "suppressed": False,
        "eligible": len(mature),
        "activated": len(activated),
        "not_activated": len(mature) - len(activated),
        "activation_rate": len(activated) / len(mature),
        "median_ms": rank(50) if timing else None,
        "p90_ms": rank(90) if timing else None,
        "immature": None if 0 < immature < MINIMUM else immature,
        "source_event_count": sum(start <= parse(e["occurred_at"]) < end for e in b.events),
    }


def expected(b, deployed, days, hours, activation_event, cutoff):
    span = timedelta(days=days)
    if deployed > cutoff:
        return {"status": "collecting", "difference": None, "pre": None, "post": None}
    pre = window_result(b, deployed - span, deployed, hours, activation_event)
    if deployed + span > cutoff:
        return {"status": "collecting", "difference": None, "pre": pre, "post": None}
    post = window_result(b, deployed, deployed + span, hours, activation_event)
    if pre["suppressed"] or post["suppressed"]:
        return {"status": "insufficient", "difference": None, "pre": pre, "post": post}
    return {"status": "compared", "difference": post["activation_rate"] - pre["activation_rate"],
            "pre": pre, "post": post}


def write_fixture():
    b = build()
    cases = []
    for name, deployed_text, days, hours, activation_event, cutoff_text in CASES:
        deployed = parse(deployed_text + "Z")
        cutoff = parse(cutoff_text + "Z") if cutoff_text else CLOCK
        query = {"release": f"web-{len(cases) + 1:02d}", "deployed_at": stamp(deployed), "days": days,
                 "start_event": START_EVENT, "activation_event": activation_event, "hours": hours}
        cases.append({"name": name, "query": query, "cutoff": stamp(cutoff),
                      "expected": expected(b, deployed, days, hours, activation_event, cutoff)})
    (ROOT / "fixtures" / "release_cases.json").write_text(json.dumps({
        "description": "Fictional visitors with declared first product views and purchase delays. Times are UTC.",
        "clock": stamp(CLOCK), "minimum": MINIMUM, "visitors": b.visitors, "events": b.events, "cases": cases,
    }, indent=1) + "\n")


if __name__ == "__main__":
    write_fixture()
