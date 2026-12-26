import { describe, expect, it } from "vitest";
import {
  activation, activationEntries, activationResult, activationText, demoWindow, formatDuration, histogramBounds, nearestRank,
  type ActivationEntry, type ActivationQuery, type Category, type EventEnvelope, type ReceivedEvent,
} from "../../packages/analytics";
import cases from "../../fixtures/activation_cases.json";
import fixture from "../../fixtures/synthetic_events.json";

const received = (event: EventEnvelope): ReceivedEvent => ({
  ...event, received_at: new Date(Date.parse(event.occurred_at) + 1000).toISOString(), source: "synthetic",
});
const caseEvents = (cases.events as EventEnvelope[]).map(received);
const query = (segments: Category[] = []): ActivationQuery => ({ ...(cases.query as Omit<ActivationQuery, "segments">), segments });
const entries = (count: number, values: Partial<ActivationEntry> = {}) =>
  Array.from({ length: count }, (): ActivationEntry => ({ category: "furniture", immature: false, duration_ms: 60000, ...values }));

describe("activation timing", () => {
  it("matches the independently declared fixture outcomes", () => {
    const report = activation(caseEvents, query(cases.segments as Category[]), cases.minimum);
    expect(report.overall).toEqual(cases.expected.overall);
    expect(report.immature).toBe(cases.expected.immature);
    expect(report.comparison).toEqual(cases.expected.comparison);
    expect(report.comparison_status).toBe("shown");
    expect(report.fact.source_event_count).toBe(cases.expected.source_event_count);
    expect(report.overall.histogram!.reduce((total, bin) => total + bin.count, 0)).toBe(report.overall.activated);
  });

  it("scores each edge case as declared", () => {
    expect(activationEntries(caseEvents, query())).toHaveLength(cases.visitors.filter((visitor) => visitor.outcome !== "excluded").length);
    const byVisitor = (id: string) => activationEntries(caseEvents.filter((event) => event.anonymous_id === id), query())[0];
    for (const visitor of cases.visitors) {
      const entry = byVisitor(visitor.visitor);
      if (visitor.outcome === "excluded") expect(entry).toBeUndefined();
      else expect(entry, visitor.visitor).toEqual({
        category: visitor.category, immature: visitor.outcome === "immature",
        duration_ms: visitor.outcome === "activated" ? visitor.duration_ms : null,
      });
    }
  });

  it("does not depend on input order", () => {
    const shuffled = [...caseEvents].reverse();
    expect(activation(shuffled, query(), 5)).toEqual(activation(caseEvents, query(), 5));
  });

  it("removes deleted subjects from every count", () => {
    const remaining = caseEvents.filter((event) => event.anonymous_id !== "anon-act-f30");
    const report = activation(remaining, query(), 5);
    expect(report.overall.eligible).toBe(cases.expected.overall.eligible - 1);
    expect(report.overall.activated).toBe(cases.expected.overall.activated - 1);
  });

  it("uses integer nearest-rank percentiles", () => {
    const thirty = Array.from({ length: 30 }, (_, index) => index + 1);
    expect(nearestRank(thirty, 90)).toBe(27);
    expect(nearestRank(thirty, 50)).toBe(15);
    expect(nearestRank([4], 90)).toBe(4);
    expect(nearestRank([1, 2, 3, 4], 50)).toBe(2);
    expect(nearestRank([], 50)).toBeNull();
  });

  it("suppresses small cohorts and small timing groups", () => {
    const tiny = activationResult(entries(4), 10, "2026-11-02T00:00:00.000Z", query(), 5);
    expect(tiny.suppressed).toBe(true);
    expect(tiny.overall).toEqual({ eligible: null, activated: null, not_activated: null, activation_rate: null, median_ms: null, p90_ms: null, histogram: null });
    expect(tiny.fact.source_event_count).toBeNull();
    expect(tiny.fact.source_watermark).toBeNull();
    expect(activationText(tiny.fact)).toMatch(/too small/);

    const fewActivated = activationResult([...entries(4), ...entries(6, { duration_ms: null })], 10, null, query(), 5);
    expect(fewActivated.overall).toMatchObject({ eligible: 10, activated: 4, not_activated: 6, median_ms: null, p90_ms: null, histogram: null });
    expect(fewActivated.fact.caveats).toContain("Timing hidden below 5 activated visitors.");

    const fewImmature = activationResult([...entries(5), ...entries(2, { immature: true, duration_ms: null })], 7, null, query(), 5);
    expect(fewImmature.immature).toBeNull();
  });

  it("withholds a comparison when either segment or the remainder could be derived below the threshold", () => {
    const pair: Category[] = ["furniture", "lighting"];
    const base = [...entries(6), ...entries(6, { category: "lighting" })];
    expect(activationResult(base, 0, null, query(pair), 5).comparison_status).toBe("shown");
    expect(activationResult([...base, ...entries(3, { category: "textiles" })], 0, null, query(pair), 5).comparison_status).toBe("withheld");
    expect(activationResult([...base, ...entries(5, { category: null })], 0, null, query(pair), 5).comparison_status).toBe("shown");
    const small = activationResult([...entries(6), ...entries(4, { category: "lighting" })], 0, null, query(pair), 5);
    expect(small).toMatchObject({ comparison: null, comparison_status: "withheld" });
    expect(small.overall.eligible).toBe(10);
    expect(activationResult(base, 0, null, query(), 5).comparison_status).toBe("off");
  });

  it("clips histogram bins to the completion window", () => {
    expect(histogramBounds(3600000)).toEqual([300000, 1800000, 3600000]);
    expect(histogramBounds(48 * 3600000).at(-1)).toBe(48 * 3600000);
    expect(histogramBounds(720 * 3600000)).toHaveLength(9);
  });

  it("produces a stable aggregate fact without identifiers on the seeded storefront", () => {
    const events = (fixture as EventEnvelope[]).map(received);
    const storeQuery: ActivationQuery = { ...demoWindow, start_event: "product_viewed", activation_event: "purchase_completed", hours: 168, segments: [] };
    const report = activation(events, storeQuery);
    expect(report.overall).toMatchObject({ eligible: 168, activated: 62, not_activated: 106, median_ms: 540000, p90_ms: 86940000 });
    expect(report.immature).toBe(120);
    expect(report.fact.id).toBe(activation(events, { ...storeQuery }).fact.id);
    expect(report.fact.id).not.toBe(activation(events, { ...storeQuery, hours: 24 }).fact.id);
    expect(activationText(report.fact)).toBe("62 of 168 eligible visitors reached purchase completed within 7 days of their first product viewed (36.9%). Median 9 min; 90th percentile 1 d.");
    const exported = JSON.stringify(report);
    expect(exported).not.toMatch(/anon-|event_id|anonymous_id|session-/);
  });

  it("formats elapsed time", () => {
    expect(formatDuration(0)).toBe("0 sec");
    expect(formatDuration(540000)).toBe("9 min");
    expect(formatDuration(5400000)).toBe("1 hr 30 min");
    expect(formatDuration(86940000)).toBe("1 d");
    expect(formatDuration(90000000)).toBe("1 d 1 hr");
    expect(formatDuration(null)).toBe("—");
  });
});
