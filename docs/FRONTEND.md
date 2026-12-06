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
