# Activation bottleneck report

This report uses the bundled fictional storefront. It shows how PathStory reads conversion and elapsed time together. The numbers describe synthetic data only and are not evidence of real shopper behavior or product impact.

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

Most activation happens in the first visit (51 of 62 within 30 minutes). The remaining activators returned one to seven days later. Furniture entries activated at a higher rate than lighting entries, and lighting activators all purchased in their first visit. These differences are descriptive.

## Hypothesis to test

This is a hypothesis, not a finding. If visitors who leave without purchasing in their first visit get a clearer route back to checkout, more of them might activate within seven days without lengthening the median. A controlled experiment with a planned split, screened in **Experiment traffic** for sample ratio mismatch, would be needed to estimate any effect.

## Limits

The fixture's visit schedule is deterministic, so its timing clusters reflect how it was generated. Visitors can activate outside the tracked browser or after the window. Late arrivals and deletions change the counts. The five-visitor threshold limits small-group drilldowns and does not establish anonymity.
