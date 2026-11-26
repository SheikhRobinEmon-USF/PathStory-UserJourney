# PathStory release audit

| Gate | Status | Evidence |
| --- | --- | --- |
| Event contract and SDK consent | PASS | 10 valid and 20 invalid cases; SDK queue, redaction, retry and withdrawal checks |
| Ingestion and tenant isolation | PASS | PostgreSQL API integration, including 1,000 late and repeated inputs |
| Report correctness | PASS | Fixed funnel counts, ordered paths and UTC retention expectations in both runtimes |
| Source-backed stories and export | PASS | Desktop and mobile Playwright with linked source parameters, pin and JSON export |
| Deletion and retention | PASS | PostgreSQL test for raw, consent and derived removal; live browser-to-PostgreSQL workflow |
| Static demo | PASS | Desktop/mobile Chromium flows; no collector requests during simulated actions |
| Accessibility | PASS | Tested routes clear axe WCAG A/AA browser checks, keyboard and mobile reflow assertions |
| Dependency inventories | PASS | Production pnpm and Python advisory checks returned no known vulnerabilities. Both CycloneDX inventories generated. |
| Container build on this executor | BLOCKED | The managed Docker VFS store ran out of space unpacking base layers. The API, migrations, PostgreSQL and live browser workflow ran independently. |
| GitHub Pages | BLOCKED | GitHub returned 403 when enabling Pages via the connected integration. The repository owner can select GitHub Actions as the Pages source and run the deployment workflow. |
