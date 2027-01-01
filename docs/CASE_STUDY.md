# Case study: PathStory

## Problem

Analytics dashboards usually show a conversion rate without showing how it was computed: which events counted, what the denominator was, which time window applied, or whether a drop is real or an instrumentation gap. Developers face the mirror problem. A tracking call returns 200, but nothing shows which fields were accepted or why an event was dropped.

I built PathStory to make both sides inspectable, without collecting more data than necessary.

## Approach

**Consent first.** The SDK is inert until the host app grants consent. It accepts only events and properties declared in the tracking plan, so a typo or an extra field fails loudly instead of silently polluting reports. The sample store's checkout note field is never read by the SDK, and a browser test checks this.

**One definition, two engines.** The static demo computes reports in TypeScript; the collector computes them in Python and SQL. Every metric is defined once in [ARCHITECTURE.md](../ARCHITECTURE.md) and checked against fixtures whose expected values are written out by hand rather than produced by either engine. Edge cases such as equal timestamps, sub-millisecond times and inclusive deadlines have explicit fixture cases, because those are where independent implementations tend to drift apart.

**Results you can trace.** Each report emits a fact record with its query version, settings, counts and the time of the newest source event. A pinned story stores that record next to the analyst's note, so someone else can reopen the exact query. Deleting a subject invalidates any story that used their events.

## Results

On the fictional storefront, 461 sessions viewed a product in the first two weeks of November; 319 added to cart, 236 started checkout and 136 purchased within 30 minutes (29.5%). The largest drop is at add to cart, 142 sessions.

Activation timing adds a second view of the same data: 62 of 168 visitors purchased within seven days of their first product view. Most of them (51) did so within 30 minutes; the remaining 11 came back one to seven days later. [Full example](ACTIVATION_REPORT.md)

The ingest path handles 50-event batches at a 147.9 ms p95. A funnel over a million events takes 2.2 s, which misses the 2 s target; see [TESTING.md](../TESTING.md).

## What I would do next

- Precompute daily session tables to bring large funnels under 2 s.
- Add a server-side ingest endpoint for backend events.
- Run a small usability study with the demo dataset. The browser tests show that tasks can be completed, not that they are easy.

The data is synthetic throughout. It demonstrates calculation and interface behavior, not real shopping behavior.
