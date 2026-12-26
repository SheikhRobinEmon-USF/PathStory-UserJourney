# PathStory product frontend

PathStory uses the property setup flow in Google Analytics and the event verification flow in Firebase DebugView as product references. The PathStory sequence is **create a project → configure allowed origins → initialize the SDK → verify a first event**. Built-in reports cover activity, funnels, paths, retention, and source-linked explanations. [Google Analytics setup](https://support.google.com/analytics/answer/9304153) and [Firebase DebugView](https://firebase.google.com/docs/analytics/debugview)

The interface uses Next.js App Router 16, React 19, TypeScript, Tailwind CSS 4, and self-hosted Geist. Native modal dialogs support workspace search and link sharing. The activity chart shows daily counts as a keyboard-accessible chart and table. The share link restores the dates, selected funnel step, and comparison setting. [Next.js static exports](https://nextjs.org/docs/app/guides/static-exports) and [W3C dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)

The overview opens on the largest displayed drop-off by count and shows the preceding-step denominator. Reporting periods support custom UTC dates, and the overview can compare activity totals with the preceding equal-length period. Tracking setup exposes the tracking plan and links directly to the accepted test receipt. [Industry research and redesign priorities](UI_UX_RESEARCH.md)

**Send test event** opens a labeled **Test receipt** for a synthetic `app_opened`. Setup receipts appear through their exact link in the debugger. Each project keeps the newest 20 receipts for up to 24 hours. Connected verification requires an analyst or admin and an allowed dashboard origin. Reports, story facts, and the ordinary event stream use events from normal tracking.

## Browser and connected workspaces

GitHub Pages serves the analytics UI and a fictional demo. You can create browser projects, send simulated events, inspect them and build reports. The browser stores those projects locally.

To collect real events, start or deploy the FastAPI/PostgreSQL collector and choose **Connect collector** in the project workspace. Configure the exact frontend origin in `PATHSTORY_WEB_ORIGINS` and the app origins in `PATHSTORY_COLLECT_ORIGINS`. Live projects are tenant-scoped, and each project limits collection to its configured origins. To send a real test event from the dashboard, also include the dashboard origin in the collector and project collection allowlists. Use HTTPS for a collector reached from the public dashboard.

Upgrade an existing collector to Alembic revision `0004` before using connected setup verification. Normal instrumentation continues to send consented SDK events to `/v1/collect`.

## Funnel revenue opportunity

Select a transition in **Funnels**, then enter the assumed lift in percentage points and the expected USD value per final conversion. For intermediate transitions, the calculator holds the observed downstream completion rate constant. The stage lift is capped at the remaining drop-off. The output uses the same date range, counting unit, segment, and conversion window as the funnel and identifies the source fact. Forecasts use fractional expected completions and round revenue to cents. Inputs stay in the report page and are separate from saved facts.

For the fictional checkout funnel, a one-percentage-point lift at Add to cart and $50 per final conversion estimates $98.27. At the final purchase transition the same assumptions estimate $118.00. These scenarios use observed counts and assumed uplift. Controlled experiments are needed to estimate actual uplift.

## Activation timing

Open **Activation timing**, or follow **Measure time from …** under a funnel. Choose a start event, a meaningful activation event, and a completion window from one hour to 30 days. The report shows eligible visitors, the activation rate, the median and 90th percentile time among activated visitors, mature visitors who did not activate, and immature entries excluded at the cutoff. An elapsed-time table bins activated visitors into fixed intervals clipped to the window. For product or cart start events, two entry categories can be compared. The JSON export holds the fact, histogram and comparison aggregates with the query version and source watermark, and no identifiers or event payloads.

PostgreSQL computes entries in the database and returns only an aggregate distribution by category, maturity and elapsed milliseconds. The browser engine and the API's in-process fallback share the same definitions. Setup test receipts live in their own table and never enter the report. Deleted subjects are removed from the source rows before any calculation. For the fictional storefront in the full seeded window, 62 of 168 eligible visitors purchased within seven days of their first product view (36.9%). The median was 9 minutes and the 90th percentile was 1 day. 120 later entries were immature. [Bottleneck report](ACTIVATION_REPORT.md)

## Experiment traffic integrity

Open **Experiment traffic**, set the planned share for variant A, and import a CSV containing one experiment and reporting window. Use the header `unit_id,variant` followed by pseudonymous experimental unit IDs and either `A` or `B`. IDs may contain letters, digits, periods, underscores, and hyphens. Files up to 4 MiB are processed in browser memory. The monitor shows aggregate counts and keeps the file out of the collector and browser storage.

The monitor counts each unit once. It reports repeated same-variant rows and excludes units assigned to both variants, with a warning to investigate. Pearson’s chi-square goodness-of-fit test uses the planned allocation, one degree of freedom, and a 1% significance threshold. It requires at least five expected assignments in each variant. A 65/35 split over 10,000 assignments against a 50/50 plan produces χ² = 900 and a sample ratio mismatch. A matching split passes the allocation check. Use independent units, a preselected comparison window and expected split, and investigate conflicts or imbalance before interpreting outcomes.
