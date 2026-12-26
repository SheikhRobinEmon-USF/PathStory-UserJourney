"""Generate the activation timing fixture shared by the browser, Python and PostgreSQL tests.

Each fictional visitor declares the outcome it is built to produce. The expected report is calculated from
those declarations, not by running an engine, so every runtime is checked against the same reference.
"""

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
START = datetime(2026, 11, 5, tzinfo=UTC)
END = datetime(2026, 11, 11, tzinfo=UTC)
HOURS = 48
WINDOW = timedelta(hours=HOURS)
MINUTE_MS, HOUR_MS, DAY_MS = 60_000, 3_600_000, 86_400_000
BOUNDS = [5 * MINUTE_MS, 30 * MINUTE_MS, HOUR_MS, 6 * HOUR_MS, DAY_MS, 3 * DAY_MS, 7 * DAY_MS, 14 * DAY_MS, 30 * DAY_MS]
MINIMUM = 5


def stamp(value):
    return value.isoformat(timespec="milliseconds").replace("+00:00", "Z")


class Builder:
    def __init__(self):
        self.events = []
        self.visitors = []
        self.serial = 0

    def event(self, visitor, name, occurred, category=None, event_id=None, occurred_text=None):
        self.serial += 1
        properties = (
            {"product_id": "p-12", "category": category}
            if name == "product_viewed"
            else {"cart_count": 1, "amount_band": "50-99"}
        )
        self.events.append(
            {
                "schema_version": "1.0",
                "event_id": event_id or f"acac0000-0000-4000-8000-{self.serial:012x}",
                "project_id": "demo-store",
                "anonymous_id": f"anon-act-{visitor}",
                "session_id": f"session-act-{visitor}",
                "event_name": name,
                "occurred_at": occurred_text or stamp(occurred),
                "properties": properties,
                "consent_category": "analytics",
            }
        )

    def visitor(self, key, category, outcome, duration_ms=None):
        """Record what this visitor should contribute: excluded, immature, missed or activated."""
        self.visitors.append({"visitor": f"anon-act-{key}", "category": category, "outcome": outcome,
                              "duration_ms": duration_ms})


def build():
    b = Builder()
    # Thirty furniture visitors activate after 10, 20, ... 300 minutes, so p50 and p90 are the 15th and 27th values.
    for index in range(1, 31):
        entered = START + timedelta(hours=index)
        b.event(f"f{index:02d}", "product_viewed", entered, "furniture")
        b.event(f"f{index:02d}", "purchase_completed", entered + timedelta(minutes=10 * index))
        b.visitor(f"f{index:02d}", "furniture", "activated", 10 * index * MINUTE_MS)
    # Eight lighting visitors: six activate after one to six hours and two never purchase.
    for index in range(1, 9):
        entered = START + timedelta(days=1, hours=index)
        b.event(f"l{index}", "product_viewed", entered, "lighting")
        if index <= 6:
            b.event(f"l{index}", "purchase_completed", entered + timedelta(hours=index))
            b.visitor(f"l{index}", "lighting", "activated", index * HOUR_MS)
        else:
            b.visitor(f"l{index}", "lighting", "missed")

    entered = START + timedelta(days=2)
    # A repeated start does not restart the clock.
    b.event("repeat", "product_viewed", entered, "textiles")
    b.event("repeat", "product_viewed", entered + timedelta(days=1), "textiles")
    b.event("repeat", "purchase_completed", entered + timedelta(days=1, hours=1))
    b.visitor("repeat", "textiles", "activated", 25 * HOUR_MS)
    # Only the first activation after entry is timed.
    b.event("dup", "product_viewed", entered, "textiles")
    b.event("dup", "purchase_completed", entered + timedelta(hours=2))
    b.event("dup", "purchase_completed", entered + timedelta(hours=3))
    b.visitor("dup", "textiles", "activated", 2 * HOUR_MS)
    # The deadline is inclusive; one millisecond later misses it.
    b.event("deadline", "product_viewed", entered, "textiles")
    b.event("deadline", "purchase_completed", entered + WINDOW)
    b.visitor("deadline", "textiles", "activated", HOURS * HOUR_MS)
    b.event("late", "product_viewed", entered, "textiles")
    b.event("late", "purchase_completed", entered + WINDOW + timedelta(milliseconds=1))
    b.visitor("late", "textiles", "missed")
    # Equal timestamps follow the event ID order used by funnels.
    tie = entered + timedelta(hours=5)
    b.event("tie-after", "product_viewed", tie, "textiles", "acac0000-0000-4000-8000-00000000ff01")
    b.event("tie-after", "purchase_completed", tie, event_id="acac0000-0000-4000-8000-00000000ff02")
    b.visitor("tie-after", "textiles", "activated", 0)
    b.event("tie-before", "product_viewed", tie, "textiles", "acac0000-0000-4000-8000-00000000ff04")
    b.event("tie-before", "purchase_completed", tie, event_id="acac0000-0000-4000-8000-00000000ff03")
    b.visitor("tie-before", "textiles", "missed")
    # Sub-millisecond digits are truncated: both events share one millisecond and order by event ID.
    b.event("micro", "product_viewed", tie, "textiles", "acac0000-0000-4000-8000-00000000ff05",
            stamp(tie).replace(".000Z", ".0009Z"))
    b.event("micro", "purchase_completed", tie, event_id="acac0000-0000-4000-8000-00000000ff06",
            occurred_text=stamp(tie).replace(".000Z", ".0001Z"))
    b.visitor("micro", "textiles", "activated", 0)
    # An activation before the entry does not count.
    b.event("before", "purchase_completed", entered)
    b.event("before", "product_viewed", entered + timedelta(hours=1), "textiles")
    b.visitor("before", "textiles", "missed")
    # A visitor whose first known start precedes the window belongs to an earlier cohort.
    b.event("earlier", "product_viewed", START - timedelta(hours=12), "textiles")
    b.event("earlier", "product_viewed", START + timedelta(hours=1), "textiles")
    b.event("earlier", "purchase_completed", START + timedelta(hours=2))
    b.visitor("earlier", "textiles", "excluded")
    # Entries without a complete follow-up window are immature, even when they already activated.
    for index in range(1, 7):
        late_entry = END - WINDOW + timedelta(hours=index - 1)
        b.event(f"recent{index}", "product_viewed", late_entry, "textiles")
        if index == 1:
            b.event(f"recent{index}", "purchase_completed", late_entry + timedelta(minutes=5))
        b.visitor(f"recent{index}", "textiles", "immature")
    return b


def summary(visitors, with_histogram=False):
    mature = [v for v in visitors if v["outcome"] in ("activated", "missed")]
    durations = sorted(v["duration_ms"] for v in mature if v["outcome"] == "activated")
    if len(mature) < MINIMUM:
        return None
    timing = len(durations) >= MINIMUM
    rank = lambda percent: durations[-(-percent * len(durations) // 100) - 1]
    result = {
        "eligible": len(mature),
        "activated": len(durations),
        "not_activated": len(mature) - len(durations),
        "activation_rate": len(durations) / len(mature),
        "median_ms": rank(50) if timing else None,
        "p90_ms": rank(90) if timing else None,
    }
    if with_histogram:
        window = HOURS * HOUR_MS
        bounds = [bound for bound in BOUNDS if bound < window] + [window]
        # Bins are (previous bound, bound]; the first bin starts at zero and includes it.
        result["histogram"] = [
            {"upper_ms": upper, "count": sum(1 for value in durations if lower < value <= upper)}
            for lower, upper in zip([-1, *bounds[:-1]], bounds, strict=True)
        ]
    return result


def write_fixture():
    b = build()
    query = {"start": stamp(START), "end": stamp(END), "start_event": "product_viewed",
             "activation_event": "purchase_completed", "hours": HOURS}
    by = lambda category: [v for v in b.visitors if v["category"] == category]
    expected = {
        "overall": summary(b.visitors, True),
        "immature": sum(v["outcome"] == "immature" for v in b.visitors),
        "comparison": [{"segment": c, **summary(by(c))} for c in ("furniture", "lighting")],
        "source_event_count": sum(START <= datetime.fromisoformat(e["occurred_at"]) < END for e in b.events),
    }
    (ROOT / "fixtures" / "activation_cases.json").write_text(json.dumps({
        "description": "Fictional visitors with declared activation outcomes. Times are UTC.",
        "query": query, "segments": ["furniture", "lighting"], "minimum": MINIMUM,
        "visitors": b.visitors, "events": b.events, "expected": expected,
    }, indent=1) + "\n")


if __name__ == "__main__":
    write_fixture()
