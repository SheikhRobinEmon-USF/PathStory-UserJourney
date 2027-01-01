# PathStory

[![CI](https://github.com/SheikhRobinEmon-USF/PathStory-UserJourney/actions/workflows/ci.yml/badge.svg)](https://github.com/SheikhRobinEmon-USF/PathStory-UserJourney/actions/workflows/ci.yml)

PathStory is a consent-based product analytics tool for websites you own. It has a small TypeScript SDK, a FastAPI collector backed by PostgreSQL, and a Next.js dashboard for funnels, paths, retention, time to activation and release comparisons. Every number in a report can be traced to the query settings and source events that produced it.

**[Live demo](https://sheikhrobinemon-usf.github.io/PathStory-UserJourney/)** runs entirely in the browser on a fictional storefront dataset. It sends no tracking requests.

![Journey overview showing a four-step checkout funnel with the cart drop-off selected](docs/screenshots/overview.png)

## Features

- **SDK with an opt-in gate.** Nothing is queued or sent until the host app grants consent. Events are typed against a tracking plan, unknown properties are rejected, and form text and query strings are never captured.
- **Collector.** Validates each event against a versioned JSON Schema, checks the origin, deduplicates by event ID, rejects events older than 7 days or more than 5 minutes in the future, and rate-limits per project.
- **Reports.** Ordered funnels (by session or visitor), paths before or after an event, retention cohorts, activation timing with median and 90th percentile, before and after comparisons around a release, and a sample ratio mismatch check for A/B assignments.
- **Traceable results.** Each report produces a fact record with its query version, window, counts and source watermark. Facts can be pinned with an annotation and exported as JSON without event rows or identifiers.
- **Privacy controls.** Groups under 5 subjects are suppressed, subject deletion removes events, consent records and affected saved facts, and a scheduled sweep enforces retention.
- **Roles and tenants.** Viewer, analyst and admin roles, with every query scoped to the signed-in tenant.

## How it works

```
host app ── consent ──> @pathstory/web SDK ──> FastAPI collector ──> PostgreSQL
                                                                          │
                     Next.js dashboard <── report API (SQL funnels and activation)
```

The same report definitions are implemented twice: in TypeScript (`packages/analytics`) for the static demo, and in Python and SQL (`services/api`) for the collector. Shared fixtures in `fixtures/` keep the two in agreement. See [ARCHITECTURE.md](ARCHITECTURE.md) for metric definitions and data boundaries.

## Run it

### Static demo

Requires Node 22.13 or later and pnpm 11.

```sh
pnpm install --frozen-lockfile
make dev
```

Open <http://localhost:3000>. The demo stores projects and simulated events in the browser. `make demo` serves the production static export at <http://localhost:3100>.

### With the collector

Requires Docker with Compose, Python 3.12+ and Make.

```sh
make local
```

This starts the dashboard, API and PostgreSQL, runs migrations, seeds the fictional project and schedules an hourly retention sweep. Open <http://localhost:3000> and choose **Connect collector**. The username is `operator`; its generated password is in the ignored `.env` file under `PATHSTORY_ACCOUNTS`. API docs are at <http://localhost:8000/docs>.

To instrument your own app, create a project, add its origin, and copy the snippet from **SDK quickstart**. **Send test event** confirms the setup without affecting reports. The [SDK README](packages/sdk-web/README.md) covers the API.

## Tests

```sh
make setup
pnpm exec playwright install chromium
make check   # lint, types, unit tests, API tests, production build
pnpm e2e     # Playwright on desktop and mobile viewports, with axe checks
```

Set `PATHSTORY_TEST_DATABASE_URL` to an empty PostgreSQL database to run the API tests against PostgreSQL instead of SQLite. [TESTING.md](TESTING.md) describes what is covered and lists benchmark results.

## Project layout

| Path | Contents |
| --- | --- |
| `apps/web` | Next.js dashboard and sample store |
| `packages/sdk-web` | Browser SDK |
| `packages/analytics` | TypeScript report engine used by the static demo |
| `packages/contracts` | Event schema and tracking plan |
| `services/api` | FastAPI collector, report API, Alembic migrations |
| `fixtures`, `scripts` | Generated fictional data and the generators that produce it |
| `tests` | Unit, integration and Playwright tests |

## Limitations

- Web only. There are no mobile SDKs and no server-side ingest.
- The million-event funnel benchmark takes 2.2 s, above the 2 s target.
- Login uses locally configured accounts. A hosted deployment needs TLS and a real identity provider.
- The demo data is generated. It shows how reports behave, not how real shoppers behave.

## More

[User guide](docs/GUIDE.md) · [Case study](docs/CASE_STUDY.md) · [Security](SECURITY.md) · [Data and asset licenses](DATA_LICENSES.md)

The GitHub Pages site is built from `pages-app/`, regenerated with `bash scripts/export_branch_pages.sh`.

## License

MIT
