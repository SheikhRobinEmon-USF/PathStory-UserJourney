"""Measure the local collector and an indexed synthetic PostgreSQL funnel."""

import argparse
import json
import math
import os
import secrets
import statistics
from concurrent.futures import ThreadPoolExecutor
from time import perf_counter
from uuid import uuid4

import httpx


def describe(samples):
    ordered = sorted(samples)
    return {
        "samples": len(samples),
        "p50_ms": round(statistics.median(ordered) * 1000, 1),
        "p95_ms": round(ordered[math.ceil(len(ordered) * 0.95) - 1] * 1000, 1),
    }


def measure_ingest(args):
    from datetime import UTC, datetime

    url = f"{args.api.rstrip('/')}/v1/collect"
    stamp = datetime.now(UTC).isoformat()
    with httpx.Client(timeout=20, trust_env=False) as client:

        def send(_index):
            subject = f"anon-{uuid4()}"
            session = f"session-{uuid4()}"
            events = [
                {
                    "event_id": str(uuid4()),
                    "anonymous_id": subject,
                    "session_id": session,
                    "project_id": args.project,
                    "schema_version": "1.0",
                    "consent_category": "analytics",
                    "occurred_at": stamp,
                    "event_name": "product_viewed",
                    "properties": {"product_id": "p-12", "category": "furniture"},
                }
                for _ in range(args.batch_size)
            ]
            start = perf_counter()
            response = client.post(url, json={"events": events}, headers={"Origin": args.origin})
            latency = perf_counter() - start
            response.raise_for_status()
            if not all(item["status"] == "accepted" for item in response.json()["results"]):
                raise RuntimeError("Benchmark requires a fresh set of accepted synthetic events")
            return latency

        send(0)  # Warm up the connection and application.
        with ThreadPoolExecutor(max_workers=args.concurrency) as pool:
            samples = list(pool.map(send, range(args.batches)))
    return {"batch_size": args.batch_size, "concurrency": args.concurrency, **describe(samples)}


def measure_funnel(args):
    from datetime import UTC, datetime
    from types import SimpleNamespace

    from app.analytics import DEFAULT_STEPS, FunnelQuery
    from app.db import database
    from app.sql_funnel import postgres_funnel
    from sqlalchemy import text

    if not args.database_url:
        raise ValueError("--database-url is required for the PostgreSQL benchmark")
    project_id = f"benchmark-{secrets.token_hex(8)}"
    project = SimpleNamespace(id=project_id, tenant_id=project_id, minimum_cohort=5)
    start = datetime(2026, 11, 1, tzinfo=UTC)
    end = datetime(2026, 11, 15, tzinfo=UTC)
    query = FunnelQuery(
        start=start, end=end, steps=DEFAULT_STEPS, minutes=30, entity="session", segment="all"
    )
    engine = database(args.database_url)
    try:
        with engine.begin() as connection:
            # Temporary tables shadow only this connection's ledger, leaving existing projects untouched.
            connection.execute(
                text("CREATE TEMP TABLE events (LIKE public.events INCLUDING INDEXES) ON COMMIT DROP")
            )
            connection.execute(
                text("""
                INSERT INTO events
                    (tenant_id, event_id, project_id, anonymous_id, event_name, occurred_at,
                     received_at, source, skew_seconds, envelope)
                SELECT :project, md5(sequence::text)::uuid::text, :project, 'anon-' || (sequence / 4)::text,
                       (ARRAY['product_viewed', 'add_to_cart', 'checkout_started', 'purchase_completed'])[sequence % 4 + 1],
                       :start + (sequence / 4 % 12) * interval '1 day' + (sequence % 4) * interval '1 minute',
                       :start + (sequence / 4 % 12) * interval '1 day' + (sequence % 4) * interval '1 minute',
                       'synthetic', 0,
                       jsonb_build_object('properties', jsonb_build_object('category', 'furniture', 'product_id', 'p-12'))
                FROM generate_series(0, :total - 1) AS sequence
            """),
                {"project": project.id, "start": start, "total": args.events},
            )
            connection.execute(text("ANALYZE pg_temp.events"))
            samples = []
            for run in range(args.samples + 1):
                started = perf_counter()
                report = postgres_funnel(connection, project, query)
                elapsed = perf_counter() - started
                if (
                    report["counts"] != [args.events // 4] * 4
                    or report["fact"]["source_event_count"] != args.events
                ):
                    raise RuntimeError("Indexed benchmark counts do not match deterministic input")
                if run:
                    samples.append(elapsed)
        return {
            "indexed_events": args.events,
            "concurrency": 1,
            "warmup_runs": 1,
            "eligible": report["fact"]["eligible"],
            "completed": report["fact"]["completed"],
            **describe(samples),
        }
    finally:
        engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    ingest = commands.add_parser("ingest")
    ingest.add_argument("--api", default="http://localhost:8000")
    ingest.add_argument("--origin", default="http://localhost:3000")
    ingest.add_argument("--project", default="independent-store")
    ingest.add_argument("--batches", type=int, default=60)
    ingest.add_argument("--batch-size", type=int, default=50)
    ingest.add_argument("--concurrency", type=int, default=4)
    funnel = commands.add_parser("funnel")
    funnel.add_argument(
        "--database-url",
        default=os.getenv("DATABASE_URL"),
        help="PostgreSQL test database with PathStory migrations applied (defaults to DATABASE_URL)",
    )
    funnel.add_argument("--events", type=int, default=1_000_000)
    funnel.add_argument("--samples", type=int, default=5)
    args = parser.parse_args()
    if args.command == "funnel" and (args.events < 20 or args.events % 4 or args.samples < 1):
        parser.error("Funnel events must be divisible by four and include at least five complete sessions")
    if args.command == "ingest" and (
        not 1 <= args.batch_size <= 100 or args.batches < 1 or args.concurrency < 1
    ):
        parser.error("Ingest requires 1–100 events per batch and positive batch/concurrency counts")
    print(json.dumps(measure_ingest(args) if args.command == "ingest" else measure_funnel(args), indent=2))
