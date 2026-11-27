# Project status

The PathStory P0 implementation is available on `main`. GitHub Actions passed the production static build, verification suite, and live Docker Compose browser test. See the [release audit](RELEASE_AUDIT.md) for verified behavior and remaining deployment checks.

| Milestone | Evidence |
| --- | --- |
| M0 | JSON Schema and cross-runtime fixture tests |
| M1 | Typed SDK, sample store, consent, retry, redaction and debugger tests |
| M2 | Alembic migrations, PostgreSQL tests for 1,000 late and repeated inputs, and tenant/role enforcement |
| M3 | Golden funnel/path fixtures, late-event and repeated-start tests |
| M4 | Retention counts and browser test for evidence navigation, pinning and JSON export |
| M5 | Browser-only demo flow and PostgreSQL integration tests for raw and derived deletion |
| M6 | Browser and accessibility tests, dependency inventories, measured benchmarks and usage documentation |

GitHub Pages is configured for the repository root on `main`. The branch export places the product frontend in `pages-app/`. It supports isolated browser projects and separately connected collectors. The measured ingest latency meets its proposed target. The indexed million-event funnel missed its proposed two-second target. [Evaluation](EVALUATION.md)
