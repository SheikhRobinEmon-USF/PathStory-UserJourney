# Architecture

```mermaid
flowchart LR
    Host[First-party app] --> Consent[Host consent]
    Consent --> SDK[Typed browser SDK]
    SDK --> Collector[FastAPI collector]
    Collector --> Contract[Strict schema and origin checks]
    Contract --> Ledger[(PostgreSQL event ledger)]
    Ledger --> SQL[SQL funnel calculation]
    Ledger --> Reports[Event-time paths and retention]
    SQL --> Facts[Fact snapshots]
    Facts --> Web[Next.js dashboard]
    Reports --> Web
    Erase[Deletion and retention] --> Ledger
    Erase --> Facts
    Fixture[Fictional bundled fixture] --> Static[Browser-only report engine]
    Static --> Web
```

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Dashboard | Next.js 16 static export, React 19, Tailwind CSS 4, Lucide icons | The demo can be hosted as static files with no server. Charts are inline SVG with a table alternative. |
| SDK | Plain TypeScript ESM, no dependencies | Small enough to audit; types come from the tracking plan. |
| Event contract | JSON Schema generated from one set of property rules | The SDK guards and the Python collector validate against the same definition. |
| Collector and reports | FastAPI, Pydantic, SQLAlchemy 2, Alembic | Typed request validation and versioned migrations. |
| Storage | PostgreSQL 17 | Transactions make deletion atomic; funnels and activation run in SQL. |

Report text is generated from templates filled with computed counts. No data is sent to an LLM or any external service.

## Data boundaries

The collector accepts one public project ID per request, enforces a project-wide budget, looks up the authoritative tenant, and validates each event against the versioned JSON Schema. Browser timestamps, reported consent, and origins are input signals. Stored source and receipt data identify their provenance. Deduplication is unique per tenant and event UUID. Rejected or duplicate diagnostics carry status and a fixed reason, without payloads.

The operator exchanges configured local credentials for a two-hour signed token. Dashboard reads scope every project to the token tenant. Viewers run aggregate reports, analysts additionally read the debugger and opted-in fictional journeys and pin stories, and admins additionally delete or reset data. Individual live-browser histories are unavailable.

Tracking setup posts one synthetic `app_opened` to an analyst-or-admin endpoint with dashboard and collector origin checks. The server validates the standard SDK envelope and stores selected receipt fields in a project-scoped table with its own request budget. It keeps up to 20 receipts per project and the retention worker sweeps them after 24 hours. Stored receipts contain event metadata and omit subject and session IDs. Report queries and production consent records use the ordinary event ledger.

The browser and API each compute reports from event rows. PostgreSQL calculates funnels in the database with ordered event groups. The fallback and other reports use bounded in-process computation. Sessions are derived for each report as late events can bridge a gap. This avoids stale materialized aggregates after erasure. Saved facts are snapshots invalidated on relevant deletion or expiration. The report version, query settings, last receipt and source count establish what each snapshot used.

## Metric definitions

| Metric | Definition |
| --- | --- |
| Event | One valid, unique envelope after tenant-scoped deduplication |
| Anonymous visitor | One pseudonymous SDK instance identifier within a project. Devices, reloads, and consent resets can yield distinct IDs. |
| Session | Consecutive events in event time for an anonymous ID. A gap of at least 30 minutes starts a new session. Equal timestamps are ordered by event UUID. |
| Funnel | Each eligible session or visitor is counted at the furthest step reached in order. Every configured step is required. Each repeated start can open an independent completion window. A complete follow-up window must end before the report cutoff. The exact completion deadline is inclusive. |
| Conversion | Final-step entities divided by eligible first-step entities. A visitor-based funnel can span multiple sessions. An entry category filters the first event. |
| Drop-off | Preceding-step count minus the next-step count. The rate uses the preceding-step denominator. Immature-only entities are excluded from eligible counts. |
| Paths | Consecutive transitions over events within the report window and session, from the first anchor in the chosen direction. Page views are filtered. Small branches merge as Other if the sum passes the display threshold. |
| Retention | Unique IDs whose first known entry event falls in the chosen window. Return counts use the specified event on subsequent UTC days or Monday-start weeks. Each cell uses the original cohort size and a complete observation interval. |
| Activation timing | Each anonymous visitor enters once, on its first known start event, which must fall in the report window. An entry needs a complete follow-up window before the cutoff; open entries are counted as immature and excluded. Activation is the first activation event ordered after the entry (event time truncated to milliseconds, then event ID), with an inclusive deadline. The median and 90th percentile use the nearest rank among activated visitors. Timing is withheld below five activated visitors. A two-category comparison partitions entries by the entry event's category and is withheld unless both categories and the remaining entries are empty or meet the threshold. |
| Release comparison | Two activation timing reports over equal windows of 1 to 45 days that meet at the deployment time, which belongs to the later window. Because a visitor enters on their first known start event, a visitor counted before the release is never counted after it. Each window applies its own maturity rule. The comparison is reported only when both windows have ended by the report cutoff (otherwise "collecting") and both meet the group threshold (otherwise "insufficient"). The change is the post-release rate minus the pre-release rate. |

All report windows are half-open in UTC. Static seeded reports and PostgreSQL use matching definitions and fixtures. Five eligible entities is the default group threshold. The threshold limits small-group drilldowns and does not establish anonymity.
