# PathStory

PathStory is a consent-aware analytics workspace for your own websites and apps. Create a project, configure collection, verify events and analyze usage with funnels, paths, retention, activation timing, and source-linked evidence.

[Open the analytics workspace](https://sheikhrobinemon-usf.github.io/PathStory-UserJourney/)

![PathStory overview with a four-step checkout journey and its evidence panel](docs/screenshots/overview.png)

## Run the seeded demo

With Node 24 and pnpm 11.25:

```sh
pnpm install --frozen-lockfile
make dev
```

Open <http://localhost:3000>. Explore the fictional sample or choose **Set up a project → New project** to start with an empty browser project. In **Tracking setup**, send a test event and inspect its receipt. Browser projects and simulated events stay on the current device. `make demo` serves the production static export at <http://localhost:3100>.

## Run the local collector

Install Docker with Compose, Python 3.12+, and Make, then run:

```sh
make local
```

Open <http://localhost:3000> and use **Connect collector**. The Compose build fills in the local collector origin. The default username is `operator`. Find its randomly generated password in the local, ignored `.env` under `PATHSTORY_ACCOUNTS`. The API is at <http://localhost:8000/docs>. The Compose stack runs database migrations, seeds the fictional sample project, and schedules an hourly retention sweep.

1. Open **Analytics projects** and create a project for your app. Enter origins enabled by the collector.
2. Copy the SDK configuration from **Tracking setup**. A project can collect consented app opens, signup events, and the other events in its tracking plan.
3. Send a setup test and open its **Test receipt** in the debugger. Setup tests stay out of analytics. Send a consented event from your app and choose **Last 7 days** to see that activity.
4. Open a funnel drop-off, follow its path, and export the story as JSON. The export includes only aggregate facts and query settings.
5. Use **Privacy & settings** to verify and remove a subject’s event history.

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

The build emits `apps/web/out`. For the branch-based GitHub Pages source on `main`, run `bash scripts/export_branch_pages.sh` and commit the refreshed `pages-app/` artifact. The repository root forwards visitors to the app. The **Deploy seeded demo** workflow is available when the Pages source is set to **GitHub Actions**. See [frontend design and collection setup](docs/FRONTEND.md).
