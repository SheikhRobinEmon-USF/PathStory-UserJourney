import type { EventEnvelope, EventName } from "../contracts";

export type { EventEnvelope, EventName };
export type ReceivedEvent = EventEnvelope & { received_at: string; source: "synthetic" | "browser"; skew_seconds?: number };
export type Window = { start: string; end: string };
export type Entity = "session" | "visitor";
export type Segment = "all" | "furniture" | "lighting" | "textiles";
export type FunnelQuery = Window & { steps: EventName[]; minutes: number; entity: Entity; segment: Segment };
export type PathQuery = Window & { anchor: EventName; direction: "after" | "before"; depth: number; minimum: number };
export type RetentionQuery = Window & { cohort: EventName; returning: EventName; interval: "day" | "week" };
export type Session = { id: string; visitor: string; events: ReceivedEvent[] };
export type Fact = {
  id: string; project_id: string; query: FunnelQuery; query_version: string;
  source_watermark: string | null; source_event_count: number | null; eligible: number | null;
  completed: number | null; conversion_rate: number | null; caveats: string[];
};
export type Story = { id: string; fact: Fact; annotation: string; created_at: string };
export const dayMs = 86400000;
export const gapMs = 30 * 60000;
export const demoWindow: Window = { start: "2026-11-01T00:00:00.000Z", end: "2026-11-15T00:00:00.000Z" };
export const minimumCohort = 5;
export const defaultSteps: EventName[] = ["product_viewed", "add_to_cart", "checkout_started", "purchase_completed"];
export const activationSteps: EventName[] = ["app_opened", "signup_started", "signup_completed"];
export const eventNames: EventName[] = [...activationSteps, "product_viewed", "add_to_cart", "checkout_started", "purchase_completed", "shipping_viewed", "page_viewed"];
export const eventLabels: Record<EventName, string> = {
  product_viewed: "Product viewed", add_to_cart: "Added to cart", checkout_started: "Checkout started",
  purchase_completed: "Purchase completed", shipping_viewed: "Shipping viewed", page_viewed: "Page viewed",
  app_opened: "App opened", signup_started: "Signup started", signup_completed: "Signup completed",
};
export const observedAt = (event: ReceivedEvent) => Date.parse(event.occurred_at);
const compareText = (first: string, second: string) => first < second ? -1 : first > second ? 1 : 0;
const compare = (a: ReceivedEvent, b: ReceivedEvent) => observedAt(a) - observedAt(b) || compareText(a.event_id, b.event_id);

export function sessionize(events: ReceivedEvent[]): Session[] {
  const byVisitor = new Map<string, ReceivedEvent[]>();
  for (const event of events) {
    const group = byVisitor.get(event.anonymous_id);
    if (group) group.push(event);
    else byVisitor.set(event.anonymous_id, [event]);
  }
  return [...byVisitor.entries()].flatMap(([visitor, group]) => {
    const sessions: Session[] = [];
    let current: Session | undefined;
    let last = -Infinity;
    for (const event of group.sort(compare)) {
      const time = observedAt(event);
      if (!current || time - last >= gapMs) {
        current = { id: event.event_id, visitor, events: [] };
        sessions.push(current);
      }
      current.events.push(event);
      last = time;
    }
    return sessions;
  });
}

export function inWindow(event: ReceivedEvent, window: Window) {
  const time = observedAt(event);
  return time >= Date.parse(window.start) && time < Date.parse(window.end);
}

function funnelGroups(events: ReceivedEvent[], entity: Entity) {
  if (entity === "session") return sessionize(events).map((session) => session.events);
  const groups = new Map<string, ReceivedEvent[]>();
  for (const event of events) {
    const group = groups.get(event.anonymous_id);
    if (group) group.push(event);
    else groups.set(event.anonymous_id, [event]);
  }
  return [...groups.values()].map((group) => group.sort(compare));
}

export function funnel(events: ReceivedEvent[], query: FunnelQuery, minimum = minimumCohort, projectId = "demo-store") {
  const end = Date.parse(query.end);
  const start = Date.parse(query.start);
  const duration = query.minutes * 60000;
  const counts = query.steps.map(() => 0);
  let immature = 0;
  let sourceEvents = 0;
  let watermark: ReceivedEvent | undefined;
  const inputs = events.filter((event) => observedAt(event) < end);
  for (const event of inputs) {
    if (observedAt(event) < start) continue;
    sourceEvents++;
    if (!watermark || Date.parse(event.received_at) > Date.parse(watermark.received_at)) watermark = event;
  }
  for (const group of funnelGroups(inputs, query.entity)) {
    let best = 0;
    let recent = false;
    for (let first = 0; first < group.length; first++) {
      const event = group[first];
      const time = observedAt(event);
      if (event.event_name !== query.steps[0] || time < start) continue;
      if (query.segment !== "all" && (!("category" in event.properties) || event.properties.category !== query.segment)) continue;
      if (time + duration >= end) {
        recent = true;
        continue;
      }
      let reached = 1;
      for (let next = first + 1; next < group.length && reached < query.steps.length; next++) {
        if (observedAt(group[next]) > time + duration) break;
        if (group[next].event_name === query.steps[reached]) reached++;
      }
      best = Math.max(best, reached);
      if (best === query.steps.length) break;
    }
    if (!best && recent) immature++;
    for (let step = 0; step < best; step++) counts[step]++;
  }

  const suppressed = counts[0] < minimum;
  const eligible = suppressed ? null : counts[0];
  const completed = suppressed ? null : counts.at(-1)!;
  const rate = eligible ? completed! / eligible : null;
  const canonical = [projectId, query.start, query.end, query.entity, query.minutes, query.segment, ...query.steps].join("|");
  let checksum = 2166136261;
  for (const char of canonical) checksum = Math.imul(checksum ^ char.charCodeAt(0), 16777619);
  const fact: Fact = {
    id: `funnel-${(checksum >>> 0).toString(16).padStart(8, "0")}`,
    project_id: projectId, query, query_version: "funnel-v1",
    source_watermark: suppressed ? null : watermark?.received_at ?? null, source_event_count: suppressed ? null : sourceEvents,
    eligible, completed, conversion_rate: rate,
    caveats: [
      `Starts with ${query.minutes} minutes of follow-up ending before the report cutoff are eligible.`,
      "Late arrivals can change counts. Sequence alone cannot establish cause.",
      ...(suppressed ? [`Counts hidden below ${minimum} eligible ${query.entity}s.`] : []),
    ],
  };
  return { counts: suppressed ? counts.map(() => null) : counts, immature: suppressed || (immature > 0 && immature < minimum) ? null : immature, suppressed, fact };
}

export function overview(events: ReceivedEvent[], window: Window) {
  const scoped = events.filter((event) => inWindow(event, window));
  const sessions = sessionize(events.filter((event) => observedAt(event) < Date.parse(window.end)))
    .filter((session) => session.events.some((event) => inWindow(event, window)));
  const visitors = new Set(scoped.map((event) => event.anonymous_id)).size;
  const days = new Map<string, number>();
  for (const event of scoped) {
    const day = new Date(event.occurred_at).toISOString().slice(0, 10);
    days.set(day, (days.get(day) ?? 0) + 1);
  }
  return {
    events: scoped.length, sessions: sessions.length, visitors,
    days: [...days.entries()].sort(([a], [b]) => compareText(a, b)).map(([day, count]) => ({ day, count })),
  };
}

export function paths(events: ReceivedEvent[], query: PathQuery, minimum = minimumCohort) {
  type Edge = { level: number; from: EventName | "Other"; to: EventName | "Other"; count: number };
  const transitions = new Map<string, Edge>();
  let anchored = 0;
  const backwards = query.direction === "before";
  for (const session of sessionize(events.filter((event) => observedAt(event) < Date.parse(query.end)))) {
    const ordered = session.events.filter((event) => inWindow(event, query) && event.event_name !== "page_viewed");
    if (query.anchor === "page_viewed") continue;
    if (backwards) ordered.reverse();
    const anchor = ordered.findIndex((event) => event.event_name === query.anchor);
    if (anchor < 0) continue;
    anchored++;
    for (let level = 0; level < query.depth && anchor + level + 1 < ordered.length; level++) {
      const from = ordered[anchor + level].event_name;
      const to = ordered[anchor + level + 1].event_name;
      const key = `${level}:${from}:${to}`;
      const edge = transitions.get(key);
      if (edge) edge.count++;
      else transitions.set(key, { level, from, to, count: 1 });
    }
  }
  if (anchored < minimum) return { anchored: null, edges: [], withheld: true };
  const threshold = Math.max(query.minimum, minimum);
  const visible: Edge[] = [];
  const small = new Map<string, Edge>();
  for (const edge of transitions.values()) {
    if (edge.count >= threshold) {
      visible.push(edge);
      continue;
    }
    const key = `${edge.level}:${edge.from}`;
    const other = small.get(key);
    if (other) other.count += edge.count;
    else small.set(key, { level: edge.level, from: edge.from, to: "Other", count: edge.count });
  }
  for (const other of small.values()) if (other.count >= threshold) visible.push(other);
  return {
    anchored,
    edges: visible.sort((a, b) => a.level - b.level || b.count - a.count || compareText(a.from, b.from) || compareText(a.to, b.to)),
    withheld: [...small.values()].some((group) => group.count < threshold),
  };
}

export function retention(events: ReceivedEvent[], query: RetentionQuery, minimum = minimumCohort) {
  const end = Date.parse(query.end);
  const start = Date.parse(query.start);
  const span = dayMs * (query.interval === "week" ? 7 : 1);
  const epoch = query.interval === "week" ? Date.UTC(1970, 0, 5) : 0;
  const interval = (time: number) => Math.floor((time - epoch) / span) * span + epoch;
  const rows = new Map<number, { size: number; counts: number[] }>();
  const buckets = query.interval === "week" ? 4 : 7;
  for (const group of funnelGroups(events.filter((event) => observedAt(event) < end), "visitor")) {
    const first = group.find((event) => event.event_name === query.cohort);
    if (!first || observedAt(first) < start) continue;
    const cohort = interval(observedAt(first));
    let row = rows.get(cohort);
    if (!row) {
      row = { size: 0, counts: Array<number>(buckets).fill(0) };
      rows.set(cohort, row);
    }
    row.size++;
    const returns = new Set<number>();
    for (const event of group) {
      if (event.event_name !== query.returning) continue;
      const bucket = (interval(observedAt(event)) - cohort) / span;
      if (bucket > 0 && bucket <= buckets) returns.add(bucket - 1);
    }
    for (const bucket of returns) row.counts[bucket]++;
  }
  return [...rows.entries()].sort(([a], [b]) => a - b).map(([time, row]) => ({
    date: new Date(time).toISOString().slice(0, 10),
    size: row.size >= minimum ? row.size : null,
    counts: row.counts.map((count, index) => row.size >= minimum && time + (index + 2) * span <= end ? count : null),
  }));
}

export const formatRate = (value: number | null) => value === null ? "—" : new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 }).format(value);

export function storyText(fact: Fact) {
  if (fact.eligible === null) return "This cohort is too small to publish a conversion observation.";
  return `${fact.completed} of ${fact.eligible} eligible ${fact.query.entity}s completed all ${fact.query.steps.length} steps within ${fact.query.minutes} minutes (${formatRate(fact.conversion_rate)}).`;
}
