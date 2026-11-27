# PathStory release audit

| Gate | Status | Evidence |
| --- | --- | --- |
| Event contract and SDK consent | PASS | 10 valid and 20 invalid cases. SDK queue, redaction, retry and withdrawal checks. |
| Ingestion and tenant isolation | PASS | PostgreSQL API integration, including 1,000 late and repeated inputs |
| Report correctness | PASS | Fixed funnel counts, ordered paths and UTC retention expectations in both runtimes |
| Source-backed stories and export | PASS | Desktop and mobile Playwright with linked source parameters, pin and JSON export |
| Deletion and retention | PASS | PostgreSQL tests for raw, consent and derived removal. Live browser-to-PostgreSQL workflow. |
| Static demo | PASS | Desktop and mobile Chromium flows. Simulated actions produced zero collector requests. |
| Accessibility | PASS | Tested routes clear axe WCAG A/AA browser checks, keyboard and mobile reflow assertions |
| Dependency and secret checks | PASS | Production pnpm and Python advisory checks returned no known vulnerabilities. Gitleaks found no leaks. Both CycloneDX inventories generated. |
| Container build and live run | PASS | GitHub Actions built the Docker Compose stack and passed the authenticated browser-to-PostgreSQL flow. The managed development executor's Docker store ran out of space. |
| Ingest performance | PASS | 147.9 ms p95 at 50 events per request and four concurrent clients. |
| Million-event funnel performance | TARGET MISSED | 2.24 seconds p50 and 2.29 seconds p95 on the indexed synthetic test. All runs returned the expected counts. |
| GitHub Pages | CONFIGURED | The owner enabled branch publishing from the repository root. The public export contains the static analytics workspace and fictional data. Real collection uses a separately configured API. |

[GitHub Actions checks](https://github.com/SheikhRobinEmon-USF/PathStory-UserJourney/actions/workflows/ci.yml) · [Benchmark setup](EVALUATION.md)
