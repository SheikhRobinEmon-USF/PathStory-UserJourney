# PathStory case study

A product analyst can see a checkout rate without knowing which events counted, how the observation window was chosen, or whether the apparent drop-off reflects instrumentation. A developer can also see a successful request without knowing which event fields passed validation. PathStory makes those details inspectable from the same workspace.

The seeded overview leads with an ordered journey and its selected branch. In the initial fictional window, 461 eligible sessions view a product, 319 add to cart, 236 reach checkout, and 136 complete purchase within 30 minutes. Those counts come from the seeded ledger. The story shows the query window, unit, rule version, source watermark, counts, and alternative explanations. Pinning saves the fact snapshot and the analyst’s annotation. The redacted JSON export contains aggregate evidence without raw events.

The developer flow makes consent observable. The sample store starts with analytics off. Turning it on allows explicitly instrumented actions through the SDK, and the debugger shows the accepted payload, receive time, and schema revision. The checkout note never enters the SDK. Withdrawing consent clears pending activity. Deleting the subject invalidates affected report snapshots.

The original design uses a warm background, teal provenance signals, coral drop-off emphasis and a scrollable journey on small screens. A semantic table accompanies the path graph. Browser tests exercise the same analyst and developer workflows on desktop and phone-sized Chromium. The synthetic fixture demonstrates calculation and UX behavior. It does not provide evidence of real shopping behavior or product impact.
