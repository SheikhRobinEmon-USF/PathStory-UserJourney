"""Generate the reproducible fictional storefront dataset and contract cases."""

import argparse
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
START = datetime(2026, 11, 1, tzinfo=UTC)
EVENTS = ["product_viewed", "add_to_cart", "checkout_started", "purchase_completed"]


def seed(visitors=288):
    event_number = 0
    for index in range(visitors):
        # Deterministic proportions with different return intervals and alternate checkout behavior.
        offset = timedelta(days=index % 12, hours=9 + index % 10, minutes=index % 53)
        dates = [START + offset]
        dates += [
            dates[0] + timedelta(days=day)
            for day, divisor in [(1, 3), (3, 5), (7, 7)]
            if index % divisor == 0
        ]
        product = {
            "product_id": f"p-{12 + index % 8}",
            "category": ["furniture", "lighting", "textiles"][index % 3],
        }
        cart = {"cart_count": 1 + index % 3, "amount_band": ["50-99", "100-249", "250+"][index % 3]}
        for visit, day in enumerate(dates):
            score = (index * 67 + visit * 13) % 100
            journey = [(EVENTS[0], product, 0)]
            if score < 69:
                journey.append((EVENTS[1], product, 2))
            if score < 51:
                journey.append((EVENTS[2], cart, 5))
                if score % 3:
                    journey.append(("shipping_viewed", {}, 7))
            if score < 29:
                journey.append((EVENTS[3], cart, 9))
            for name, properties, minutes in journey:
                event_number += 1
                yield {
                    "schema_version": "1.0",
                    "event_id": f"{event_number // (1 << 48):08x}-0000-4000-8000-{event_number % (1 << 48):012x}",
                    "project_id": "demo-store",
                    "anonymous_id": f"anon-{index + 1:05d}",
                    "session_id": f"session-{index + 1:05d}-{visit}",
                    "event_name": name,
                    "occurred_at": (day + timedelta(minutes=minutes)).isoformat().replace("+00:00", "Z"),
                    "properties": properties,
                    "consent_category": "analytics",
                }


def write_fixtures():
    records = list(seed())
    (ROOT / "fixtures" / "synthetic_events.json").write_text(
        json.dumps(records, separators=(",", ":")) + "\n"
    )
    valid = records[:10]
    base = valid[0]
    mutations = [
        {"event_id": "xyz"},
        {"project_id": "/wrong"},
        {"anonymous_id": "person@example.test"},
        {"session_id": "S1"},
        {"user_id": "person@example.test"},
        {"occurred_at": "2026-11-02"},
        {"occurred_at": "2026-11-02T13:00:00"},
        {"schema_version": "2.0"},
        {"consent_category": "ads"},
        {"event_name": "form_submitted"},
        {"event_name": "constructor"},
        {"tenant_id": "t2"},
        {"properties": {"product_id": "p-12", "category": "textiles", "email": "synthetic@example.test"}},
        {"properties": {"product_id": "p-12"}},
        {"properties": {"product_id": 12, "category": "textiles"}},
        {"properties": {"product_id": "p-etc", "category": "textiles"}},
        {"properties": {"product_id": "p-12", "category": "unknown"}},
        {"properties": []},
        {"event_name": "checkout_started", "properties": {"cart_count": True, "amount_band": "50-99"}},
        {"event_name": "page_viewed", "properties": {"route": "/catalog?secret=fiction"}},
    ]
    (ROOT / "fixtures" / "contract_cases.json").write_text(
        json.dumps({"valid": valid, "invalid": [base | item for item in mutations]}, indent=2) + "\n"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--visitors", type=int, help="Write an arbitrary-sized dataset as NDJSON to stdout")
    args = parser.parse_args()
    if args.visitors is not None:
        for record in seed(args.visitors):
            print(json.dumps(record, separators=(",", ":")))
    else:
        write_fixtures()
