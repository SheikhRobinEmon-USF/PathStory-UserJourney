# Project status

Source implementation covers PathStory M0–M6. See the [release audit](RELEASE_AUDIT.md) for verified behavior and remaining deployment checks.

| Milestone | Evidence |
| --- | --- |
| M0 | JSON Schema and cross-runtime fixture tests |
| M1 | Typed SDK, sample store, consent, retry, redaction and debugger tests |
| M2 | Alembic migrations, PostgreSQL tests for 1,000 late and repeated inputs, and tenant/role enforcement |
| M3 | Golden funnel/path fixtures, late-event and repeated-start tests |
| M4 | Retention counts and browser test for evidence navigation, pinning and JSON export |
| M5 | Browser-only demo flow and PostgreSQL integration tests for raw and derived deletion |
| M6 | Browser and accessibility tests, dependency inventories, measured benchmarks and usage documentation |

The source and static build are reproducible from checked-in lockfiles. The GitHub Pages workflow requires Pages activation by the repository owner. [Evaluation](EVALUATION.md)
