# Example: time to purchase in the demo storefront

This walks through one activation timing report on the bundled fictional dataset. The numbers are synthetic.

## Definition

| Setting | Value |
| --- | --- |
| Report window | Nov 1 to 14, 2026, UTC |
| Start event | First known product view per anonymous visitor |
| Activation event | Purchase completed |
| Completion window | 7 days, inclusive deadline |
| Query version | `activation-v1`, nearest-rank percentiles |

## Observation

| Measure | Result |
| --- | ---: |
| Eligible visitors with a complete 7-day follow-up | 168 |
| Activated within 7 days | 62 (36.9%) |
| Mature visitors who did not activate | 106 |
| Median time to activation | 9 min |
| 90th percentile | 1 d (24 hr 9 min) |
| Immature entries excluded at the cutoff | 120 |

| Elapsed time | Activated visitors |
| --- | ---: |
| Up to 5 min | 0 |
| 5 to 30 min | 51 |
| 30 min to 6 hr | 0 |
| 6 hr to 1 d | 0 |
| 1 to 3 d | 6 |
| 3 to 7 d | 5 |

| Entry category | Eligible | Activated | Rate | Median | 90th percentile |
| --- | ---: | ---: | ---: | ---: | ---: |
| Furniture | 72 | 30 | 41.7% | 9 min | 1 d |
| Lighting | 48 | 16 | 33.3% | 9 min | 9 min |

Most purchases happen in the first visit: 51 of 62 within 30 minutes. The other 11 came back one to seven days later. Furniture viewers purchased at a higher rate than lighting viewers (41.7% against 33.3%), and at least 15 of the 16 lighting purchases happened within 9 minutes. With groups this small, the difference could easily be noise.

## What to test next

The gap between the first-visit purchases and the returners suggests one experiment: bring back visitors who view a product and leave without buying, for example with a saved-items reminder. If it works, the seven-day rate should rise while the median stays the same. This is an untested idea. An A/B test with a fixed split, checked on the **Experiment traffic** page, would be needed to measure it.

## Limits

The demo's visit schedule is generated, so the timing clusters reflect the generator rather than real behavior. Visitors can activate outside the tracked browser or after the window. Late arrivals and deletions change the counts. The five-visitor threshold limits small-group drilldowns and does not establish anonymity.
