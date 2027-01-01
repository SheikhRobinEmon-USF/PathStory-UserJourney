import { describe, expect, it } from "vitest";
import {
  demoWindow, releaseComparison, releaseProblem, releaseText, releaseWindows,
  type EventEnvelope, type ReceivedEvent, type ReleaseQuery,
} from "../../packages/analytics";
import cases from "../../fixtures/release_cases.json";
import fixture from "../../fixtures/synthetic_events.json";

const received = (event: EventEnvelope): ReceivedEvent => ({
  ...event, received_at: new Date(Date.parse(event.occurred_at) + 1000).toISOString(), source: "synthetic",
});
const events = (cases.events as EventEnvelope[]).map(received);
const windowOnly = (window: Record<string, unknown> | null) => window;

describe("release comparison", () => {
  it.each(cases.cases.map((item) => [item.query.release, item] as const))("%s matches the declared outcome", (_, item) => {
    const report = releaseComparison(events, item.query as ReleaseQuery, Date.parse(item.cutoff), cases.minimum);
    expect(report.status).toBe(item.expected.status);
    expect(report.difference).toBe(item.expected.difference);
    expect(windowOnly(report.pre)).toEqual(item.expected.pre);
    expect(windowOnly(report.post)).toEqual(item.expected.post);
  });

  it("covers every status and keeps the release instant in the later window", () => {
    expect(new Set(cases.cases.map((item) => item.expected.status))).toEqual(new Set(["compared", "insufficient", "collecting"]));
    const [pre, post] = releaseWindows(cases.cases[0].query as ReleaseQuery);
    expect(pre.end).toBe(post.start);
    expect(post.start).toBe("2026-12-04T00:00:00.000Z");
    const at = events.filter((event) => event.anonymous_id === "anon-rel-at-release");
    expect(releaseComparison([...at, ...at], cases.cases[0].query as ReleaseQuery, Date.parse(cases.clock), 1).post?.eligible).toBe(1);
  });

  it("does not depend on event order and publishes no identifiers", () => {
    const item = cases.cases[0];
    const forward = releaseComparison(events, item.query as ReleaseQuery, Date.parse(item.cutoff), cases.minimum);
    const reversed = releaseComparison([...events].reverse(), item.query as ReleaseQuery, Date.parse(item.cutoff), cases.minimum);
    expect(reversed).toEqual(forward);
    expect(JSON.stringify(forward)).not.toMatch(/anon-|event_id|session/);
    expect(forward.fact.id).toMatch(/^release-[0-9a-f]{8}$/);
    expect(forward.fact.source_event_count).toBe(item.expected.pre!.source_event_count! + item.expected.post!.source_event_count!);
    expect(releaseText(forward)).toContain("percentage points");
  });

  it("rejects invalid definitions", () => {
    const base = cases.cases[0].query as ReleaseQuery;
    expect(releaseProblem(base)).toBeNull();
    expect(releaseProblem({ ...base, release: "bad release" })).not.toBeNull();
    expect(releaseProblem({ ...base, activation_event: base.start_event })).not.toBeNull();
    expect(releaseProblem({ ...base, hours: 72 })).not.toBeNull();
    expect(releaseProblem({ ...base, deployed_at: "not a date" })).not.toBeNull();
  });

  it("compares the demo storefront around a mid-window release", () => {
    const demo = (fixture as EventEnvelope[]).map(received);
    const query: ReleaseQuery = { release: "checkout-2", deployed_at: "2026-11-08T00:00:00.000Z", days: 7, start_event: "product_viewed", activation_event: "purchase_completed", hours: 24 };
    const report = releaseComparison(demo, query, Date.parse(demoWindow.end));
    expect(report.status).toBe("compared");
    expect(report.pre!.end).toBe(report.post!.start);
    expect(report.difference).toBeCloseTo(report.post!.activation_rate! - report.pre!.activation_rate!, 12);
  });
});
