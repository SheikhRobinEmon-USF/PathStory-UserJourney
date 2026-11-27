# Project 03 — PathStory: Privacy-First User Journey Intelligence
> Source specification from the uploaded build kit. Section M is an example starter prompt. Follow the full milestone scope in [MASTER_PLAN.md](../MASTER_PLAN.md) when working on this repository.

**Working name, not trademark cleared.** **PRD version:** 1.0. **Status:** build specification / not implemented.
**One-line pitch:** A developer-friendly analytics SDK and evidence-first product workspace that converts consented, validated app events into understandable funnels, paths, retention, and **grounded journey narratives**.
**Target roles:** product analytics engineer, data engineer, product manager, full-stack engineer, UX researcher, privacy-minded developer.
**Primary users:** app developer implementing an event tracking plan; PM investigating friction; UX researcher reviewing a consenting demo participant's sequence.

## A. What this is / is not

PostHog and Amplitude already offer paths, funnels, segmentation, session replay, and even journey narratives. GA4 has event-collection infrastructure. **Do not claim these fundamentals are new.** PathStory differentiates through transparent event-to-story lineage, visible quality checks, an event contract debugger, privacy-preserving defaults and a complete inspectable user flow.

**“Any application” is an integration aspiration, not literal universal tracking.** P0 supports first-party websites and React SPAs that voluntarily install the JS SDK and configure permitted events. Native mobile/iOS/Android, React Native, automatic third-party app surveillance and cross-site tracking are explicitly deferred. The app cannot see events on sites where it is not installed/authorized.

**User storytelling means describing observed actions, not claiming to read intent/emotions/personality.** E.g., 'In 42 eligible sessions, 16 reached checkout, and 9 completed purchase within 30 minutes' is grounded; 'people were frustrated' is an unsupported inference. Individual journeys only for explicit opted-in demo users and authorized roles; prioritize aggregates and minimum cohort-size thresholds for general analytics.

## B. Core product journeys

### Developer integration
1. Create demo project and obtain a **public project identifier** and restricted origin allowlist; do not embed a server write secret in browser code.
2. Open SDK Quickstart. Install `@pathstory/web` (local workspace package) and add 3–5 explicitly permitted events, such as `product_viewed`, `add_to_cart`, `checkout_started`, `purchase_completed`.
3. SDK initially does **not** collect behavioral events until the sample application's consent mechanism gives a valid analytics choice (depending on the applicable legal context).
4. Track events through typed helper methods. Flush batches on visibility changes with credential-free keepalive requests. Keep retries and the queue bounded. Don't capture typed input values or arbitrary DOM text.
5. Debug Events validates schema, event naming, property allowlist, data types, dropped events, deduplication, malformed payload and latency.
6. View the event in the collector and trace schema version, client occurrence time, server receipt time, project and ingestion status.
7. Withdraw consent / reset anonymous identifier / request delete; verify all related data is removed according to the demonstrated deletion flow.

### PM/analyst
1. Choose a seeded application and time window, compare sessions, visitors and events with explicit denominators.
2. Create 3-step funnel from ordered events; set completion window and eligible cohort; inspect drop-off segments.
3. Open path graph before/after selected conversion; aggregate low-frequency paths into Other with threshold clearly indicated.
4. Explore retention cohorts and sample sessions while observing privacy permissions and cohort thresholds.
5. Select "Explain this drop-off"; **deterministic analytic facts** power an evidence-backed story with links to exact queries, counts, segments and uncertainty/limitations.
6. Pin story, add analyst annotation, export redacted report/JSON. Never output unsourced causal claims.

## C. Sitemap and visual design

| Route | Screen | P0 capability |
|---|---|---|
| `/` | Demo / project selector | seed tour and developer quickstart |
| `/projects/[id]/overview` | Product health | unique users, sessions, event count, conversion by timeframe |
| `/projects/[id]/events` | Event debugger | validated stream, schema errors, event detail / source |
| `/projects/[id]/funnels` | Funnel builder | ordered steps, conversion window, segment, exact denominators |
| `/projects/[id]/paths` | Journey map | Sankey / directed transitions with thresholded counts |
| `/projects/[id]/retention` | Cohorts / retention | daily/weekly retention with definition tooltip |
| `/projects/[id]/people` | Consented demo users | pseudonymous journey timeline; no sensitive attrs |
| `/projects/[id]/stories` | Evidence narrative | grounded story cards, annotations, link to queries |
| `/projects/[id]/settings` | Privacy & governance | consent modes, retention, delete, permitted events |
| `/sdk` | SDK docs and live sample | code examples, live seeded event simulator, inspector |

**Distinct design:** investigative product lab / editorial timeline, with warm mist background, deep teal ink, coral warning state, layered timeline rails, dense but readable provenance tags. The experience should look distinct from PrismLab's chart compositor and FeedCraft's media discovery. Screens lead with a *journey map* and evidence panel, not walls of KPI cards. Dark mode optional. Use consistent user/session distinction and explicit comparison-window labels. Avoid attention-grabbing color on uncertain conclusions.

**Signature interaction:** click drop-off link in a funnel → journey graph animates to the relevant branch → see affected events/sessions and a **sourced story** that states observation, evidence, alternative explanation, and next experiment. Open an event and see collector payload, schema mapping, and why it was accepted or discarded.

## D. Priority / exclusions

**P0:** first-party JS SDK (`track`, `page`, `identify` with opt-in, `reset`, consent, flush); demo app instrumentation; JSON schema validation; auth for dashboard; server collector with idempotency, tenant isolation and rate limits; PostgreSQL persistence; sessionization; overview, events inspector, funnels, paths, retention; deterministic narrative cards with evidence queries; role-controlled individual journey with fictional consented profiles; privacy delete; static seeded demo; tests, docs.

**P1:** a versioned tracking plan UI, bot/test traffic filters, server-to-server event ingest, event QA dashboard, cohort definitions, comparison views, anomaly detection with honest thresholds and multiple-testing caveats, optional Ollama summary restricted to fact records, batch export to Parquet.

**P2:** true session replay only after strong privacy audit, feature flag/experiment integration, mobile native SDKs, automatic event suggestions, data warehouse integration, streaming ClickHouse/Kafka, multi-org billing, predictive churn classification (no synthetic-behavior performance claims), cross-device identity only with consent and authorization.

**Explicitly excluded from P0:** form field value capture, keystroke tracking, screen recording, fingerprinting, cross-site tracking, raw IP retention, real unknown users, inferred health/financial/sensitive traits, automated psychographic profiling.

## E. Privacy and trust model

**Principles:** purpose limitation, minimization, explicit configurable consent, role isolation, retention limits, deletion/export ability and governance. EU GDPR/ePrivacy and US state laws may apply according to deployment; do not assert blanket legal compliance. For a public demonstration, collect no behavioral data from real visitors by default; seeded simulation works without network collection.

- **Consent first:** SDK keeps analytical tracking disabled until the host app passes a granted consent state where required. Host retains consent evidence/choice and can revoke; when revoked, stop collection and clear queued identifiers/events.
- **No PII default:** `anonymous_id` pseudonymous random ID; `identify(userId)` requires explicit host-controlled opt-in and a documented legal basis. No email, phone, precise geolocation, raw URL query strings, card or health details in event properties.
- **Allowlist:** only named events/properties in tracking plan. Reject free-text values and sensitive keys; cap key/value length, numeric ranges, nested depth and per-event bytes. Avoid blindly capturing DOM text or form contents.
- **Data isolation:** each JWT/session and database query scoped by authenticated `tenant_id`; browser `project_id` never grants authorization to dashboard data. Collector allows public project key with origin/rate checks and optionally app attestation, but understand origin is not true authentication. Abuse/fake events are possible; quality checks identify probable bot/spam and report trust levels.
- **Deleting:** delete user-linked events/sessions/derived aggregates/materialized views and caches in a documented bounded workflow. Test the absence after deletion. If backups remain, document retention and eventual expiration; avoid false instantaneous erasure claims.
- **Data story:** link to aggregate group; no exposed per-user narrative for small or nonconsented groups. Set configurable minimum cohort size (default demo k >= 5 for group drilldown) while acknowledging k-threshold alone is not anonymization.
- **Third-party:** no analytics vendor or external LLM invoked by default. No sending user-event content to public hosted LLMs.

## F. System architecture

```mermaid
flowchart LR
  App[Instrumented first-party app] --> Consent[Consent gate]
  Consent --> SDK[Typed JS SDK + bounded queue]
  SDK --> Collect[FastAPI event collector]
  Collect --> Validate[Schema, budget, tenant, dedupe]
  Validate --> DB[(PostgreSQL: raw events)]
  DB --> Jobs[Sessionizer + aggregate materialization]
  Jobs --> Query[Deterministic metrics/paths/funnels]
  Query --> UI[Dashboard, journeys, evidence]
  Query --> Story[FactLedger + narrative templates]
  Story --> UI
  DB --> Delete[Data deletion workflow]
  Delete --> Jobs
```

**Frontend/dashboard:** Next.js/React/TypeScript/Tailwind v4, TanStack Query/Table, ECharts + D3/Sankey or React Flow for journeys (choose graph technique based on accessibility), React Aria/Radix, timezone-safe timestamp UI. **SDK:** TypeScript, independent ESM+types build, no coupling to React, optional React hook/adapters. **Backend:** FastAPI, Pydantic, SQLAlchemy/Alembic, PostgreSQL. **Analytics:** SQL for MVP, incremental materialized aggregates; DuckDB/Parquet for optional batch exports. **Queue:** HTTP batching + job table / PostgreSQL outbox; Redis Streams optional later. Avoid Kafka/ClickHouse until a measured sustained workload requires them.

### SDK API proposal

```ts
const analytics = createPathStory({
  projectId: "public-demo-project", endpoint: "/collect",
  consent: "denied", allowedEvents: ["product_viewed", "add_to_cart", "checkout_started", "purchase_completed"]
});
analytics.setConsent("granted");
analytics.track("product_viewed", { product_id: "p-12", category: "furniture" });
analytics.page({ route: "/catalog" }); // strips search/hash by default
analytics.identify("example-user-4"); // only if opted in; host controls this call
analytics.flush();
analytics.reset();
analytics.setConsent("denied");
```

**Client behavior** includes explicit event tracking, debounced page tracking for SPAs, an event UUID for deduplication, a bounded queue, and a configurable flush interval. Use `fetch` with retry and backoff, and credential-free keepalive requests for best-effort delivery when the page is hidden. Report drops to the developer. Do not promise delivery while offline. Browser-side encryption with an exposed key does not create a secure secrets store.

### Canonical envelope (example)

```json
{
  "schema_version": "1.0",
  "event_id": "00000000-0000-4000-8000-000000000033",
  "project_id": "demo-store",
  "anonymous_id": "anon-13",
  "session_id": "session-7",
  "event_name": "checkout_started",
  "occurred_at": "2026-11-01T11:20:00Z",
  "properties": {"cart_count": 3, "amount_band": "50-99"},
  "consent_category": "analytics"
}
```

The collector adds server fields: `tenant_id`, `received_at`, validated schema revision, ingestion status, client clock skew and event source trust. Explicitly reject abusive payloads and unknown fields. No untrusted browser tenant ID can override the authenticated tenant. Never put server write secrets into browser JS.

### Data model

- `tenants(tenant_id,name,retention_days)`
- `projects(project_id,tenant_id,allowed_origins,tracking_plan_version)`
- `tracking_plans(project_id,version,allowed_events,allowed_properties)`
- `consent_states(anonymous_id,project_id,status,effective_at,source)` — do not mistake self-reported consent for independently verified legal compliance
- `events(tenant_id,project_id,event_id,anonymous_id,user_id_nullable,session_id,event_name,occurred_at,received_at,schema_version,props_jsonb,source)` unique `(tenant_id,event_id)`
- `sessions(tenant_id,project_id,session_id,started_at,last_event_at,anonymous_id)`
- `funnels(funnel_id,project_id,steps_json,window_seconds,filters_json)`
- `derived_metrics(project_id,metric_id,window_start,window_end,value,definition_hash,source_watermark)`
- `stories(story_id,project_id,fact_ids,claim,analysis_window,caveats,created_by)`
- `delete_jobs(job_id,project_id,subject_id,status,requested_at,completed_at)`

Indexes on `(tenant_id,project_id,occurred_at)`, `(project_id,anonymous_id,occurred_at)`, `(project_id,event_name,occurred_at)`; JSONB indexes only for documented query patterns. Implement retention sweeps and downsampled aggregates carefully.

## G. Analytical definitions (must be code + docs + tests)

- **Event**: accepted unique event after schema validation and dedupe.
- **Anonymous visitor**: pseudonymous ID; multiple browsers/devices can represent one person and vice versa.
- **Session:** fixed inactivity gap (default 30 minutes) applied in event time within project and anonymous ID; recompute affected windows when late events arrive.
- **Funnel conversion:** distinct eligible session (default) or visitor selected explicitly, with required events in sequence within configurable window. Document repeated starts, optional steps, out-of-order arrivals, session boundary treatment and maximum conversion per entity. Never mix users and sessions silently.
- **Drop-off:** eligible starters not completing specified later step within window; incomplete recent cohorts may be right-censored—label immature cohorts.
- **Retention:** return occurrence under explicit cohort event and return criterion; daily/weekly interval and denominator shown.
- **Path graph:** transition counts aggregated from ordered events; filter noise; low-volume branch grouped as Other, without misleading users about percentages.
- **Attribution:** describe event sequence, not causal reason. Differentiate "observed after" from "caused by".

### Journey story contract

`FactLedger` records are authoritative, generated by code:

```json
{
  "fact_id": "dropoff-2026-11-w1",
  "project_id": "demo-store",
  "definition": "session checkout_started -> purchase_completed in 30m",
  "window": ["2026-11-01T00:00:00Z", "2026-11-08T00:00:00Z"],
  "eligible_sessions": 42,
  "completed_sessions": 9,
  "conversion_rate": 0.2142857143,
  "source_event_count": 156,
  "query_version": "funnel-v1",
  "source_watermark": "2026-11-08T12:00:00Z",
  "caveats": ["synthetic demo cohort", "late events may change counts"]
}
```

Narrative text **can** state `9/42 sessions converted (21.4%)` with formula; it **cannot** state "users were confused by payment form" without corroborating evidence. Optional local LLM receives only selected fact records plus caveats and cannot query individual behavioral records; outputs undergo fact-match check and are clearly identified as AI-generated interpretation.

## H. API contract

```text
GET    /health
POST   /v1/collect                         # batch <=100, allowlisted event names
GET    /v1/projects/:id/overview
GET    /v1/projects/:id/events?cursor=&limit=
POST   /v1/projects/:id/funnels/query      # steps and time window, bounded
POST   /v1/projects/:id/paths/query        # start/end, max depth, min count
POST   /v1/projects/:id/retention/query
GET    /v1/projects/:id/sessions/:id       # role + consent guard
GET    /v1/projects/:id/stories
POST   /v1/projects/:id/stories            # verified fact refs only
POST   /v1/projects/:id/privacy/delete    # authenticated authorized request
GET    /v1/projects/:id/tracking-plan
POST   /v1/projects/:id/demo/reset        # demo tenant only
```

All dashboard endpoints require tenant-scoped auth. Collector authentication for public browser events cannot rely on a secret in JS. Rate limit by project/origin/client metadata as appropriate; do not treat CORS as a security boundary. All report responses enforce role, cohort/privacy thresholds and pagination. Avoid arbitrary SQL endpoints.

## I. Repository layout

```text
apps/web/{app,src/components,src/lib,public/seeded-demo}
apps/sample-store/{src,public}            # sample instrumented application
packages/sdk-web/{src,tests,package.json}  # publishable framework-agnostic SDK
packages/contracts/{event.schema.json,tracking-plan.schema.json,schemas.ts}
services/api/{app/routes,app/auth,app/ingest,app/db,app/analytics,app/privacy,alembic}
services/workers/{sessionize.py,aggregate.py,retention.py,delete_subject.py}
fixtures/{synthetic_events.jsonl,expected_funnels.json,expected_paths.json}
scripts/{seed_demo.py,generate_events.py,export_static_demo.py,load_test.py}
tests/{unit,integration,e2e,privacy,security}
```

## J. Milestone gates

| M | Deliverable | Exit gate |
|---|---|---|
| M0 | tracking plan and consent/privacy threat model; repo/CI; schema contracts | 10 valid + 20 invalid event fixtures verified and documented |
| M1 | SDK, sample store, consent, batching and event debugger | denied consent emits zero analytics; valid events appear with correct schema; invalid dropped |
| M2 | collector, DB, dedupe, tenant/auth, rate limit, clock skew handling | 1,000 duplicate/late events produce correct accepted counts; cross-tenant tests deny |
| M3 | sessionization, funnels and paths | golden datasets exact numerator/denominator; right-censoring and timestamp tests |
| M4 | retention, cohort filters, story FactLedger + visual UI | every claim links to source facts/metric definitions; no fabricated causality |
| M5 | governance, deletion, export, static demo | deleted subject absent across raw + derived views; static demo has no real tracking |
| M6 | load tests, access/security/a11y, public docs, case study | reproducible benchmark and user demo, measured limits and verified routes |

**Do not build generic "AI insights" before M3.** Analysts must trust event definitions and denominators first. The visual design is a core differentiator, but numerical correctness and privacy outrank animation.

## K. Test matrix

**SDK:** consent denied/granted/revoked, queue flush, SPA route deduplication, heartbeat/visibility, offline transitions, retry without duplication, malformed props stripped, no sensitive text/URL query capture.
**Collector:** oversized batch, repeated event IDs, invalid timestamp, client clock skew, forged project ID, spoofed origin, tenant mismatch, bad schema version, rate-limit/load.
**Analytics:** 30m session gap, out-of-order late events, repeated funnel steps, session vs user conversion, window boundaries, incomplete cohorts, overlapping segments, retention definitions, DST.
**Security:** role-based dashboard access and cross-tenant leakage, injection in event names/properties, CSV exports, raw event leak, privacy delete, backups limitation.
**UX:** developer can copy integration snippet and see accepted event; PM builds funnel/path and shares a sourced story; all on keyboard and mobile; empty/error/simulated state.
**Performance target (proposed):** validated batch ingest p95 <=250ms locally at modest load (50-event batches), funnel queries <2s on seeded 1m events with appropriate indexes/aggregates; report full hardware, concurrency, cache and actual observed latencies. Do not claim internet-scale capacity.

## L. Demo narrative

1. Open simulated retail app with tracking off; verify no behavioral events arrive.
2. Opt in, browse a product, add to cart and begin checkout; inspect typed events and origin.
3. Switch to analyst: view funnel and path, click the drop-off branch.
4. Open story showing exact eligible sessions and completion counts with caveats.
5. Withdraw consent and request deletion of demo identity; verify data is gone in both events and derived view.

## M. Start prompt for coding agent

> Implement **PathStory M0–M1 only**, according to this spec and `00_MASTER_BUILD_PLAN.md`. Build the typed `@pathstory/web` SDK, explicit consent gate, sample store, versioned event schema, safe batching and a local validation/debug view. Add tests that prove zero analytics events are sent before consent, unknown props are rejected, queued events clear on revocation, and no typed form contents are captured. Use fictional personas. Do not implement auto-tracking, session replay, an AI personality profiler or an unverified dashboard. Update PROJECT_STATUS with test results and stop at M1.

## N. Research/source links

- Amplitude Analytics/Journeys: https://amplitude.com/docs/analytics
- PostHog product analytics: https://posthog.com/docs/product-analytics
- PostHog capture/privacy guidance: https://posthog.com/docs/privacy/data-collection
- GA4 Measurement Protocol: https://developers.google.com/analytics/devguides/collection/protocol/ga4
- OpenTelemetry JS SDK: https://opentelemetry.io/docs/languages/js/
- GDPR data protection principles: https://commission.europa.eu/law/law-topic/data-protection/information-business-and-organisations/principles-gdpr_en
- OWASP API security: https://owasp.org/projects/api-security-project
