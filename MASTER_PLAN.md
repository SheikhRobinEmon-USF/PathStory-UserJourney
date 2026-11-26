# PathStory implementation plan

PathStory is a first-party web analytics SDK and an evidence-backed journey workspace. The [project specification](docs/PATHSTORY_SPEC.md) defines the requested behavior. The final section of that document contains an example prompt for a single milestone. This repository covers the full P0 sequence below.

| Milestone | Deliverable | Verification |
| --- | --- | --- |
| M0 | Versioned event contract, tracking plan, fixture corpus, privacy model | Both runtimes agree on 10 valid and 20 invalid envelopes |
| M1 | Typed SDK, opt-in sample store, batching and inspector | Before consent and after revocation, no events are sent. Typed notes stay out of payloads. |
| M2 | PostgreSQL ledger, bounded ingestion, deduplication, tenant and role checks | 1,000 late and repeated inputs yield 500 new rows. Cross-tenant and role tests deny access. |
| M3 | Event-time sessions, ordered funnel, thresholded paths | Golden counts, repeated starts, exact boundaries, and late-arrival tests |
| M4 | Retention and deterministic evidence stories | Cohort fixtures match, story links reproduce query settings, exported facts contain no event rows |
| M5 | Deletion, retention sweeps, local Compose stack, and static seeded experience | Deletion removes eligible subjects from raw and derived views. The static browser run issues no collector calls. |
| M6 | Reproducibility, browser and accessibility checks, benchmark, case study | Release status and actual observations in [PROJECT_STATUS.md](PROJECT_STATUS.md) and [EVALUATION.md](EVALUATION.md) |

Use patched Next.js and React, Tailwind v4, TypeScript, and Playwright in the web workspace. Use FastAPI with Pydantic, SQLAlchemy, Alembic, and PostgreSQL for local server operation. Keep hosted static demos independent from the collector. Keep P1 and P2 optional features out of this build.
