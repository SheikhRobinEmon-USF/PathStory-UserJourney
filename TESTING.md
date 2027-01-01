# Testing

All test data is generated and fictional. The tests check that reports are computed correctly and that the privacy and access rules hold. They say nothing about real user behavior.

## Running the tests

| Command | What it runs |
| --- | --- |
| `make check` | ESLint, TypeScript, Ruff, Vitest unit tests, pytest API tests, production build |
| `pnpm e2e` | Playwright workflows on a desktop and a mobile viewport, with axe accessibility checks |
| `make seed && git diff --exit-code` | Regenerates every fixture and fails if any committed fixture is out of date |

The API tests use SQLite by default. Set `PATHSTORY_TEST_DATABASE_URL` to an empty PostgreSQL database to run them against PostgreSQL; each test creates and drops its own schema. CI runs PostgreSQL, the Playwright suite, a live Docker Compose run (browser to API to PostgreSQL), dependency audits, Gitleaks and CycloneDX inventory generation.

## What is covered

**Event contract.** 10 valid and 20 invalid envelopes in `fixtures/` must be accepted or rejected identically by the TypeScript guards and the Python collector.

**SDK.** No request before consent or after withdrawal, queued events cleared on withdrawal, unknown properties rejected, query strings and form text never captured, batching across multiple requests, retries reusing the original event ID, and request timeouts.

**Collector.** 1,000 late and repeated inputs produce exactly 500 new rows. Tests cover oversized batches, invalid timestamps, clock skew, forged project IDs, disallowed origins, cross-tenant access and role checks. Event list pagination is walked to the end on both databases to check that every event appears exactly once.

**Reports.** Funnel, path and retention results are checked against expected values computed independently of the report code. Cases include repeated funnel starts, inclusive deadlines, late arrivals and the 30-minute session gap.

**Activation timing.** A fixture of 53 visitors (`scripts/generate_activation_cases.py`) declares each visitor's expected outcome. The expected result is 46 eligible, 41 activated and 6 immature, with a median of 160 minutes and a 90th percentile of 300 minutes. The TypeScript engine, the Python reference and the PostgreSQL query must all reproduce it. Cases cover repeated starts, duplicate activations, a deadline hit exactly and missed by 1 ms, equal and sub-millisecond timestamps, activation before entry, visitors from an earlier cohort, and immature entries. Further tests cover redelivery, subject deletion, setup test events and small-group suppression.

**Release comparison.** `scripts/generate_release_cases.py` declares 63 visitors over one week, each with a first product view and an optional purchase delay, and 20 release cases. Expected windows are computed directly from those declarations. The cases produce 15 comparisons, 2 insufficient results and 3 still-collecting results, and cover windows of 1 to 3 days, completion windows of 1 to 24 hours, a visitor at the exact release instant and one a millisecond before it, a cutoff exactly at and one millisecond before the end of the post-release window, repeat views that land in the next window, duplicate and earlier purchases, and an activation event that never occurs. The TypeScript engine, the Python reference and PostgreSQL must all reproduce every case. Further tests check tenant and role access, input validation, that ten setup test events around the release change nothing, and that deleting the visitor at the release instant removes exactly one post-release entry and activation.

**Deletion and retention.** Deleting a subject removes its events, consent records and any saved facts built from them, in both the browser demo and PostgreSQL.

**Revenue scenario.** For the demo funnel, a 1 percentage point lift at Add to cart and $50 per conversion gives $98.27; at Purchase completed, $118.00.

**Sample ratio mismatch.** A 65/35 split over 10,000 assignments against a 50/50 plan gives χ² = 900 and is flagged. Matching splits pass.

**Browser.** Desktop and mobile workflows: following a drop-off into paths and exporting a fact, custom date ranges and share links, SDK consent in the sample store, sending and opening a test receipt, deletion and reset, activation timing, and release monitoring. The tested routes are checked with axe (WCAG 2.2 A and AA), for keyboard access, and for horizontal overflow on an iPhone 13 viewport. The static demo is asserted to make no collector requests.

## Benchmarks

Run these only against an isolated local stack. The ingest benchmark writes synthetic events to the selected project. The funnel benchmark needs `DATABASE_URL` pointing at a migrated PostgreSQL database and uses a temporary table that is dropped afterwards.

```sh
PYTHONPATH=services/api uv run --locked python scripts/load_test.py ingest \
  --api http://localhost:8000 --origin http://localhost:3000
PYTHONPATH=services/api uv run --locked python scripts/load_test.py funnel \
  --events 1000000 --samples 5
```

Recorded on a cloud machine with 3 vCPUs (AMD EPYC 9V74) and about 10 GB of memory, with PostgreSQL 17 in Docker and a single Uvicorn worker:

| Workload | Samples | p50 | p95 | Target |
| --- | ---: | ---: | ---: | --- |
| HTTP ingest, 50 events per request, 4 concurrent clients | 60 | 104.3 ms | 147.9 ms | p95 under 250 ms: met |
| PostgreSQL funnel over 1,000,000 events, 1 client | 5 | 2,243.1 ms | 2,294.1 ms | under 2 s: missed |

The ingest timing covers the full HTTP request. The funnel timing covers only the indexed query, after one warm-up run, and excludes data loading and HTTP. The million-event fixture consists of complete four-event sessions so the expected count is exact (250,000 eligible, 250,000 completed); it is not a realistic conversion rate.

## Known gaps

- The activation and release queries have not been benchmarked at scale.
- Releases are entered per query; they are not yet stored as annotations on other reports.
- No usability study has been run; browser tests verify that tasks can be completed, not that they are easy.
