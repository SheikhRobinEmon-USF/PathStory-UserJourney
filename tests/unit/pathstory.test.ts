import { afterEach, describe, expect, it, vi } from "vitest";
import { createPathStory, type Diagnostic, type EventEnvelope } from "../../packages/sdk-web/src";
import { validEnvelope } from "../../packages/contracts";
import { defaultSteps, demoWindow, funnel, paths, retention, sessionize, type ReceivedEvent } from "../../packages/analytics";
import cases from "../../fixtures/contract_cases.json";
import fixture from "../../fixtures/synthetic_events.json";
import golden from "../../fixtures/expected_reports.json";

const events = (fixture as EventEnvelope[]).map((event): ReceivedEvent => ({
  ...event, received_at: new Date(Date.parse(event.occurred_at) + 1000).toISOString(), source: "synthetic",
}));

afterEach(() => vi.useRealTimers());

describe("contract and SDK", () => {
  it("accepts the valid fixtures and rejects all malformed fixtures", () => {
    expect(cases.valid.every(validEnvelope)).toBe(true);
    expect(cases.invalid.some(validEnvelope)).toBe(false);
  });

  it("sends nothing before consent or after a revoked queue", async () => {
    const send = vi.fn(async (batch: EventEnvelope[]) => batch.map(() => ({ status: "accepted" as const })));
    const sdk = createPathStory({ projectId: "demo-store", endpoint: "/collect", allowedEvents: defaultSteps, transport: send });
    expect(sdk.track("product_viewed", { product_id: "p-12", category: "furniture" })).toBe(false);
    await sdk.flush();
    sdk.setConsent("granted");
    expect(sdk.track("product_viewed", { product_id: "p-12", category: "furniture" })).toBe(true);
    sdk.setConsent("denied");
    await sdk.flush();
    expect(send).not.toHaveBeenCalled();
    sdk.dispose();
  });

  it("removes queries and fragments, rejects unknown properties, and deduplicates consecutive routes", async () => {
    const send = vi.fn(async (batch: EventEnvelope[]) => batch.map(() => ({ status: "accepted" as const })));
    const sdk = createPathStory({ projectId: "demo-store", endpoint: "/collect", allowedEvents: [...defaultSteps, "page_viewed"], transport: send });
    sdk.setConsent("granted");
    expect(sdk.page({ route: "/catalog?note=fictional#user" })).toBe(true);
    expect(sdk.page({ route: "/catalog?favorite=secret" })).toBe(false);
    const invalid = { product_id: "p-12" as const, category: "furniture" as const, note: "typed text" };
    expect(sdk.track("product_viewed", invalid)).toBe(false);
    expect(sdk.identify("person-not-permitted")).toBe(false);
    await sdk.flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toHaveLength(1);
    expect(send.mock.calls[0][0][0].properties).toEqual({ route: "/catalog" });
    expect(JSON.stringify(send.mock.calls)).not.toMatch(/fictional|secret|typed text/);
    sdk.dispose();
  });

  it("backs off and retries with the original idempotency key", async () => {
    vi.useFakeTimers();
    const send = vi.fn(async (batch: EventEnvelope[]) => batch.map(() => ({ status: "duplicate" as const })))
      .mockRejectedValueOnce(new Error("offline"));
    const diagnostics: Diagnostic[] = [];
    const sdk = createPathStory({ projectId: "demo-store", endpoint: "/collect", consent: "granted", allowedEvents: defaultSteps,
      transport: send, onDiagnostic: (item) => diagnostics.push(item) });
    sdk.track("product_viewed", { product_id: "p-12", category: "furniture" });
    await sdk.flush();
    await sdk.flush();
    expect(send).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500);
    await sdk.flush();
    expect(send.mock.calls[0][0][0].event_id).toBe(send.mock.calls[1][0][0].event_id);
    expect(diagnostics.map((item) => item.status)).toEqual(["queued", "retry", "duplicate"]);
    sdk.dispose();
  });

  it("bounds the queue, aborts an in-flight request on revoke, and rotates the anonymous id", async () => {
    const send = vi.fn(async (batch: EventEnvelope[], signal: AbortSignal) => {
      if (batch.length > 1) await new Promise<void>((_, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
      return batch.map(() => ({ status: "accepted" as const }));
    });
    const statuses: Diagnostic[] = [];
    const sdk = createPathStory({ projectId: "demo-store", endpoint: "/collect", consent: "granted", allowedEvents: defaultSteps,
      transport: send, onDiagnostic: (item) => statuses.push(item) });
    for (let i = 0; i < 101; i++) sdk.track("product_viewed", { product_id: "p-12", category: "furniture" });
    expect(statuses.filter((item) => item.status === "queued")).toHaveLength(100);
    expect(statuses.some((item) => item.status === "dropped")).toBe(true);
    sdk.setConsent("denied");
    expect(send.mock.calls[0][1].aborted).toBe(true);
    sdk.setConsent("granted");
    sdk.track("product_viewed", { product_id: "p-12", category: "furniture" });
    await sdk.flush();
    expect(send.mock.calls[1][0]).toHaveLength(1);
    expect(send.mock.calls[0][0][0].anonymous_id).not.toBe(send.mock.calls[1][0][0].anonymous_id);
    sdk.dispose();
  });
});

describe("analytical definitions", () => {
  it("matches independently calculated fixture denominators", () => {
    const report = funnel(events, { ...demoWindow, steps: defaultSteps, minutes: 30, entity: "session", segment: "all" });
    expect(report.counts).toEqual(golden.funnel);
    const graph = paths(events, { ...demoWindow, anchor: "checkout_started", direction: "after", depth: 2, minimum: 5 });
    expect(graph.anchored).toBe(golden.path.anchored);
    expect(graph.edges).toEqual(golden.path.edges);
    const cohort = retention(events, { ...demoWindow, cohort: "product_viewed", returning: "product_viewed", interval: "day" });
    expect(cohort[0]).toEqual(golden.retention_first);
  });

  it("reconciles late events and treats exactly 30 minutes as a new session", () => {
    const set = [0, 30, 16, 60].map((minute, index) => ({
      ...events[0], event_id: String(index), occurred_at: new Date(Date.parse(demoWindow.start) + minute * 60000).toISOString(),
    }));
    expect(sessionize(set.slice(0, 2))).toHaveLength(2);
    expect(sessionize(set)).toHaveLength(2);
    expect(sessionize(set)[0].events.map((event) => event.event_id)).toEqual(["0", "2", "1"]);
  });

  it("handles repeated steps, latest possible starts, UTC offsets, and incomplete cohorts", () => {
    const samples = [
      ["product_viewed", "2026-11-01T00:00:00Z"],
      ["product_viewed", "2026-11-01T00:28:00Z"],
      ["product_viewed", "2026-10-31T20:32:00-04:00"],
      ["purchase_completed", "2026-11-01T00:35:00Z"],
    ] as const;
    const set = samples.map(([name, time], index) => ({
      ...events[0], event_id: String(index), event_name: name, occurred_at: time,
    }) as ReceivedEvent);
    const query = { start: demoWindow.start, end: "2026-11-01T01:00:00.000Z", steps: [defaultSteps[0], defaultSteps[0], defaultSteps[3]],
      minutes: 10, entity: "session", segment: "all" } as const;
    expect(funnel(set, { ...query, steps: [...query.steps] }, 1).counts).toEqual([1, 1, 1]);
    expect(funnel([set[2]], { ...query, steps: [...query.steps], end: "2026-11-01T00:41:00.000Z" }).counts).toEqual([null, null, null]);
  });

  it("distinguishes session and visitor funnels and excludes immature-only starters", () => {
    const first = { ...events[0], occurred_at: "2026-11-01T01:00:00Z" };
    const second = { ...first, event_id: "b", event_name: "purchase_completed", occurred_at: "2026-11-01T01:45:00Z" } as ReceivedEvent;
    const recent = { ...first, event_id: "c", anonymous_id: "recent", occurred_at: "2026-11-01T02:40:00Z" };
    const query = { start: demoWindow.start, end: "2026-11-01T03:00:00Z", minutes: 60, steps: [defaultSteps[0], defaultSteps[3]] as (typeof defaultSteps)[number][], segment: "all" } as const;
    expect(funnel([first, second, recent], { ...query, entity: "session" }, 1).counts).toEqual([1, 0]);
    expect(funnel([first, second, recent], { ...query, entity: "visitor" }, 1).counts).toEqual([1, 1]);
    expect(funnel([first, second, recent], { ...query, entity: "visitor" }, 1).immature).toBe(1);
  });
});
