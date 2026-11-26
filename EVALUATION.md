# Evaluation

Synthetic inputs verify report correctness and load behavior. They do not measure customer behavior.

## Correctness

The initial demo window has 288 pseudonymous IDs, 461 sessions and 1,308 accepted events. The four-step session funnel has 461 eligible sessions and 136 completions, or 29.5%. The golden fixtures were calculated independently from the generated session and event lists. TypeScript and the PostgreSQL API tests assert funnel steps, path edges and at least one full retention row.

The browser suite covers the drop-off-to-story flow, data export, SDK consent, omitted checkout text, deletion, reset, desktop and mobile route reflow, keyboard use and reduced motion. The local browser test sends opted-in events through FastAPI and verifies their removal from PostgreSQL. See [release audit](RELEASE_AUDIT.md) for the measured run.

## Reproduce load measurements

Run the ingest benchmark only against an isolated local test stack. It adds synthetic events to the selected collector project. Set DATABASE_URL to an isolated PostgreSQL database with PathStory migrations applied before running the funnel benchmark. Its temporary table is scoped to one benchmark connection and drops on completion.

```sh
PYTHONPATH=services/api uv run --locked python scripts/load_test.py ingest \
  --api http://localhost:8000 --origin http://localhost:3000
PYTHONPATH=services/api uv run --locked python scripts/load_test.py funnel \
  --events 1000000 --samples 5
```

The recorded benchmark uses an AMD EPYC 9V74 cloud executor with three visible CPUs, approximately 10 GB of memory, PostgreSQL 17 in a local Docker container, and a single Uvicorn process. The ingest timer surrounds a full HTTP batch request. The funnel timer covers an indexed PostgreSQL query with one warm-up and excludes fixture insertion and HTTP. The million-event fixture uses regular four-event sessions and compact envelope rows. Results are specific to that synthetic workload.

## Measured results

| Workload | Samples | p50 | p95 | Result |
| --- | ---: | ---: | ---: | --- |
| HTTP ingest, 50 valid events per request, concurrency 4 | 60 | 104.3 ms | 147.9 ms | Below the proposed 250 ms p95 target |
| Indexed PostgreSQL funnel over 1,000,000 events, concurrency 1 | 5 | 2,243.1 ms | 2,294.1 ms | Above the proposed 2-second target |

The indexed query returned 250,000 eligible sessions and 250,000 completions on all five measured runs. This load fixture intentionally uses complete sessions to establish an exact expected count. It does not estimate real conversion.
