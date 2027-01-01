# User guide

## Demo and connected workspaces

The [hosted demo](https://sheikhrobinemon-usf.github.io/PathStory-UserJourney/) runs without a server. Its projects and simulated events are stored in your browser, and **Reset demo** under **Privacy & settings** restores the original dataset.

To collect real events, run the collector (`make local`) and choose **Connect collector**. Two settings control which origins it accepts:

- `PATHSTORY_WEB_ORIGINS`: the exact origin of the dashboard.
- `PATHSTORY_COLLECT_ORIGINS`: the origins of the apps that send events. Each project can narrow this further.

To send a test event from the dashboard, add the dashboard origin to both lists. Use HTTPS when the collector is reached from a public dashboard. Collectors created before setup verification was added must be migrated to Alembic revision `0004`.

## Set up tracking

1. In **Manage projects**, create a project and enter the origins your app is served from.
2. Open **SDK quickstart** and copy the configuration into your app. Call `setConsent("granted")` from your consent banner; the SDK sends nothing before that.
3. Choose **Send test event**. The dashboard sends one `app_opened` event and opens its receipt, showing when it occurred, when it arrived and which schema version validated it.

Test events are stored separately from normal traffic and never appear in reports. Each project keeps its 20 most recent test receipts for 24 hours. Sending one requires the analyst or admin role.

## Reports

All reports use UTC and half-open date ranges. The date picker offers presets and custom dates, and **Share report** copies a link that restores the dates and selection. Groups smaller than 5 are withheld rather than shown as zero.

### Overview and funnels

The overview shows the checkout funnel and selects its largest drop-off. The panel on the right gives the count lost at that step, the denominator it is measured against, and links to the paths around it.

In **Funnels**, choose 2 to 6 ordered steps, whether to count sessions or visitors, a conversion window of 5 minutes to 24 hours, and an optional product category for the first step. A session ends after 30 minutes of inactivity. Visitor funnels can span sessions.

**Revenue scenario** estimates the effect of a lift at one step. Enter an assumed lift in percentage points and a value per completed conversion. Later steps keep their observed completion rates, and the lift cannot exceed the remaining drop-off. For the demo funnel, a 1 point lift at Add to cart with $50 per conversion gives $98.27. The result is an estimate from assumed inputs, not a forecast.

### Paths

Paths show the most common next or previous events around an anchor event, within a session. Page views are excluded. Small branches are merged into "Other". Paths use every session containing the anchor, not only the sessions that dropped off a funnel.

### Retention

A cohort is the set of visitors whose first chosen event falls in a given day or week (weeks start on Monday). Each cell shows how many returned with the return event in a later period. Cells are left empty when the cohort has fewer than 5 visitors or the return period has not fully elapsed.

### Activation timing

Open **Activation timing**, or follow **Measure time from ...** below a funnel. Choose:

- a **start event**, such as Product viewed,
- an **activation event**, such as Purchase completed,
- a **completion window** from 1 hour to 30 days,
- optionally, two **product categories** to compare (available when the start event has a category).

Each visitor is counted once, from their first start event in the date range. Visitors whose completion window extends past the end of the range are listed as still in window and left out. The report gives the activation rate, the median and 90th percentile time among visitors who activated, a breakdown of elapsed times, and the count of visitors who did not activate. Timing is hidden when fewer than 5 visitors activated. A category comparison is hidden when either category, or the visitors outside both, number fewer than 5, because the hidden group could otherwise be worked out by subtraction.

**Export JSON** saves the aggregates with the query version and the time of the latest source event. It contains no visitor IDs or event properties.

[Example: activation in the demo storefront](ACTIVATION_REPORT.md)

### Release monitoring

Open **Release monitoring** to compare activation before and after a deployment. Enter a release name (letters, digits, periods, underscores or hyphens), the deployment time in UTC, the length of each window, and the same start event, activation event and completion window as in activation timing. The two windows have equal length and meet at the deployment time.

The table shows eligible visitors, activated visitors, the activation rate, the median time and visitors still in window for each side, then the change in percentage points. A comparison is shown only when:

- the post-release window has ended (before that the report says it is still collecting data), and
- each window has at least 5 eligible visitors (otherwise the windows are hidden as insufficient).

The completion window must be shorter than each comparison window. Setup test events are never counted. The change is descriptive: seasonality, traffic mix and other launches in the same period can move the metric as well. **Export JSON** saves the two windows and the query details without identifiers.

![Release monitoring comparing the seven days before and after release checkout-2](screenshots/release-monitoring.png)

For the demo storefront, release `checkout-2` on Nov 8 with 7-day windows gives 30.6% of 144 visitors purchasing within a day before it and 30.0% of 120 after it, a change of 0.6 points down.

### Experiment traffic

This page checks whether an A/B test's observed assignments match the planned split (a sample ratio mismatch check). Set the planned percentage for variant A and import a CSV with the header `unit_id,variant`, where `variant` is `A` or `B`. Files up to 4 MiB are read in the browser and never uploaded.

Each unit is counted once. Repeated rows with the same variant are reported; units assigned to both variants are excluded and flagged. The check is a chi-square goodness-of-fit test at the 1% level and needs at least 5 expected units per variant. Choose the split and the date range before looking at results.

## Stories

Opening the story for a funnel shows its query details: the query version, an ID derived from the query settings, the number of source events and the time of the latest one. **Pin story** saves these with your annotation. Deleting a subject whose events contributed to a pinned story removes that story. Exports contain aggregate counts only.

## Deleting data

Under **Privacy & settings**, enter a subject identifier and choose **Delete subject**. This removes the subject's events, consent records and any saved stories that used them. On a collector, this requires the admin role. For about a week afterwards the collector discards new events for that subject, so delayed retries cannot restore deleted data. Browser events are kept for 30 days by default.
