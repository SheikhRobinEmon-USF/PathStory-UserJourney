# PathStory release audit

| Gate | Status | Evidence |
| --- | --- | --- |
| Event contract and SDK consent | PASS | 10 valid and 20 invalid cases. SDK checks cover multi-batch delivery, transport timeouts, credential-free background delivery, redaction, and withdrawal. |
| Ingestion and tenant isolation | PASS | PostgreSQL API integration, including 1,000 late and repeated inputs |
| Report correctness | PASS | Fixed funnel counts, ordered paths and UTC retention expectations in both runtimes |
| Source-backed stories and export | PASS | Desktop and mobile Playwright with linked source parameters, pin and JSON export |
| Deletion and retention | PASS | PostgreSQL tests for raw, consent and derived removal. Live browser-to-PostgreSQL workflow. |
| Static demo | PASS | Desktop and mobile Chromium flows cover project creation and synchronization across tabs. Simulated actions produced zero collector requests. Browsers without Web Locks use best-effort synchronization. |
| Collector session and debugger | PASS | Unit tests cover token expiration and rejected sessions. The live browser test verifies that refreshing the debugger retrieves new receipts. |
| Journey and setup redesign | PASS | Desktop and mobile Chromium checks cover custom UTC dates, share links, selection of the largest displayed drop-off, and event verification. PostgreSQL checks cover receipt isolation by project, tenant, and role. The live browser opens the exact test receipt. [Design research](docs/UI_UX_RESEARCH.md) |
| Setup receipt isolation | PASS | Five setup events produced five exact receipts while fixed-window reports and story facts stayed identical in PostgreSQL and the browser simulator. Integration tests cover duplicate IDs, permissions, origin checks, the 20-receipt limit, expiry, and normal collection. [Frontend workflow](docs/FRONTEND.md) |
| Funnel revenue opportunity | PASS | The seeded funnel reconciles to $98.27 at Add to cart and $118.00 at Purchase completed for one percentage point of uplift and $50 per final conversion. Tests cover stage switching, the conversion cap, cent rounding, and unavailable inputs. These are scenario estimates. [Calculator method](docs/FRONTEND.md#funnel-revenue-opportunity) |
| Activation timing | PASS | A declared fixture of 53 fictional visitors (46 eligible, 41 activated, 6 immature) reproduced p50 160 min and p90 300 min in the browser engine, the Python reference, and PostgreSQL 16 SQL. It covers repeated starts, duplicate activations, the inclusive deadline, equal and sub-millisecond timestamps, prior activations, earlier cohorts, and immature entries. Tests also cover duplicate deliveries, deletion, setup receipts, tenant and role access, small-group suppression and comparison withholding. [Metric definition](ARCHITECTURE.md#metric-definitions) |
| Experiment traffic integrity | PASS | Both balanced fixtures passed and both imbalanced fixtures were flagged. At 65/35 across 10,000 assignments, χ² was 900 against a 50/50 plan. Browser checks cover CSV import and confirm that no collector request occurs. [Import format and test assumptions](docs/FRONTEND.md#experiment-traffic-integrity) |
| Accessibility | PASS | Tested routes clear axe WCAG A/AA browser checks, keyboard and mobile reflow assertions |
| Dependency and secret checks | PASS | Production pnpm and Python advisory checks returned no known vulnerabilities. Gitleaks found no leaks. Both CycloneDX inventories generated. |
| Container build and live run | PASS | GitHub Actions built the Docker Compose stack and passed the authenticated browser-to-PostgreSQL flow. The managed development executor's Docker store ran out of space. |
| Ingest performance | PASS | 147.9 ms p95 at 50 events per request and four concurrent clients. |
| Million-event funnel performance | TARGET MISSED | 2.24 seconds p50 and 2.29 seconds p95 on the indexed synthetic test. All runs returned the expected counts. |
| GitHub Pages | PASS | Branch publishing serves the [public analytics workspace](https://sheikhrobinemon-usf.github.io/PathStory-UserJourney/pages-app/) with fictional data. Real collection uses a separately configured API. |

[GitHub Actions checks](https://github.com/SheikhRobinEmon-USF/PathStory-UserJourney/actions/workflows/ci.yml) · [Benchmark setup](EVALUATION.md)
