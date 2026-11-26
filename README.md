# PathStory

PathStory follows consented web events through validation, sessions, funnels, paths, and retention. Explore where a fictional checkout loses sessions, inspect the supporting counts, and pin or export an evidence story with its source query.

![PathStory overview with a four-step checkout journey and its evidence panel](docs/screenshots/overview.png)

## Run the seeded demo

With Node 24 and pnpm 11.25:

```sh
pnpm install --frozen-lockfile
make dev
```

Open <http://localhost:3000>. The demo uses 288 fictional browser IDs and covers November 1–14, 2026. Reports are computed in the browser. The sample store uses an in-browser collector and starts with analytics off. `make demo` serves the production static export at <http://localhost:3100>.

## Run the local collector

Install Docker with Compose, Python 3.12+, and Make, then run:

```sh
make local
```

Open <http://localhost:3000> and use **Connect local collector**. The default username is `operator`. Find its randomly generated password in the local, ignored `.env` under `PATHSTORY_ACCOUNTS`. The API is at <http://localhost:8000/docs>. The Compose stack runs database migrations, seeds the fictional sample project, and schedules an hourly retention sweep.

1. In **Sample store**, view an item while analytics is off. The delivery log stays empty.
2. Enable analytics and complete a sample checkout. Open **Events** to inspect the accepted envelopes.
3. Choose **Last 7 days** in reports for newly collected activity or use the seeded date window to explore a complete cohort.
4. Open a funnel drop-off, follow its path, and export the story as JSON. The export includes only aggregate facts and query settings.
5. Withdraw consent in the store, then delete the displayed subject in **Privacy & settings**. Use the event debugger to verify removal.

The SDK is a local workspace package. See [SDK integration](packages/sdk-web/README.md) for its API and [security](SECURITY.md) for scope and deployment boundaries.

## Verify

```sh
make setup
pnpm exec playwright install chromium
make check
pnpm e2e
```

Set `PATHSTORY_TEST_DATABASE_URL` to an isolated PostgreSQL instance to exercise PostgreSQL integration and funnel scoring. Tests create and clean up their own named schemas. See [architecture and metric definitions](ARCHITECTURE.md), [benchmarks](EVALUATION.md), [case study](docs/CASE_STUDY.md), and [current release status](PROJECT_STATUS.md).

## Static deployment

The build emits `apps/web/out`. For a GitHub Pages project subpath, build with `PATHSTORY_BASE_PATH=/PathStory-UserJourney`. The Pages workflow handles the base path from GitHub when the repository owner selects **GitHub Actions** under **Settings → Pages → Source** and runs the **Deploy seeded demo** workflow.
