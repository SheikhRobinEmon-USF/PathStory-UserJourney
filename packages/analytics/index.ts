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

export type Category = Exclude<Segment, "all">;
export const categories: Category[] = ["furniture", "lighting", "textiles"];
export const categoryEvents: EventName[] = ["product_viewed", "add_to_cart"];
export type ActivationQuery = Window & { start_event: EventName; activation_event: EventName; hours: number; segments: Category[] };
export type HistogramBin = { upper_ms: number; count: number };
export type ActivationSummary = {
  eligible: number | null; activated: number | null; not_activated: number | null; activation_rate: number | null;
  median_ms: number | null; p90_ms: number | null;
};
export type ActivationFact = ActivationSummary & {
  id: string; project_id: string; query: ActivationQuery; query_version: "activation-v1"; percentile_method: "nearest-rank";
  source_watermark: string | null; source_event_count: number | null; caveats: string[];
};
export type ActivationReport = {
  overall: ActivationSummary & { histogram: HistogramBin[] | null };
  immature: number | null; suppressed: boolean;
  comparison: (ActivationSummary & { segment: Category })[] | null;
  comparison_status: "off" | "shown" | "withheld";
  fact: ActivationFact;
};
/** One visitor's entry: its segment, whether its follow-up window is still open, and elapsed time to activation. */
export type ActivationEntry = { category: string | null; immature: boolean; duration_ms: number | null };

const minuteMs = 60000;
const hourMs = 60 * minuteMs;
export const activationQueryVersion = "activation-v1";
export const maxActivationHours = 720;
export const histogramBoundsMs = [5 * minuteMs, 30 * minuteMs, hourMs, 6 * hourMs, dayMs, 3 * dayMs, 7 * dayMs, 14 * dayMs, 30 * dayMs];

/** Inclusive upper bounds for the elapsed-time histogram, clipped to the completion window. */
export function histogramBounds(windowMs: number) {
  return [...histogramBoundsMs.filter((bound) => bound < windowMs), windowMs];
}

/** Nearest-rank percentile on ascending values, using integer arithmetic so every runtime picks the same rank. */
export function nearestRank(sorted: number[], percent: number) {
  if (!sorted.length) return null;
  return sorted[Math.floor((percent * sorted.length + 99) / 100) - 1];
}

/**
 * Score each visitor once. The entry is the visitor's first known start event (event time, then event ID),
 * and it must fall inside the report window. Entries need a complete follow-up window before the cutoff.
 * Activation is the first activation event ordered after the entry, with an inclusive deadline.
 */
export function activationEntries(events: ReceivedEvent[], query: ActivationQuery): ActivationEntry[] {
  const start = Date.parse(query.start);
  const end = Date.parse(query.end);
  const duration = query.hours * hourMs;
  const entries: ActivationEntry[] = [];
  for (const group of funnelGroups(events.filter((event) => observedAt(event) < end), "visitor")) {
    const first = group.findIndex((event) => event.event_name === query.start_event);
    if (first < 0) continue;
    const entry = group[first];
    const time = observedAt(entry);
    if (time < start) continue;
    const category = "category" in entry.properties && typeof entry.properties.category === "string" ? entry.properties.category : null;
    if (time + duration >= end) {
      entries.push({ category, immature: true, duration_ms: null });
      continue;
    }
    let elapsed: number | null = null;
    for (let next = first + 1; next < group.length; next++) {
      const candidate = observedAt(group[next]);
      if (candidate > time + duration) break;
      if (group[next].event_name === query.activation_event) {
        elapsed = candidate - time;
        break;
      }
    }
    entries.push({ category, immature: false, duration_ms: elapsed });
  }
  return entries;
}

function summarize(entries: ActivationEntry[], minimum: number) {
  const mature = entries.filter((entry) => !entry.immature);
  const durations = mature.flatMap((entry) => entry.duration_ms === null ? [] : [entry.duration_ms]).sort((a, b) => a - b);
  if (mature.length < minimum) {
    return { summary: { eligible: null, activated: null, not_activated: null, activation_rate: null, median_ms: null, p90_ms: null }, durations: [], timing: false };
  }
  const timing = durations.length >= minimum;
  return {
    summary: {
      eligible: mature.length, activated: durations.length, not_activated: mature.length - durations.length,
      activation_rate: durations.length / mature.length,
      median_ms: timing ? nearestRank(durations, 50) : null, p90_ms: timing ? nearestRank(durations, 90) : null,
    },
    durations, timing,
  };
}

/** Thresholded aggregate report shared by the browser engine and the collector API. */
export function activationResult(entries: ActivationEntry[], sourceEvents: number, watermark: string | null,
  query: ActivationQuery, minimum = minimumCohort, projectId = "demo-store"): ActivationReport {
  const overall = summarize(entries, minimum);
  const suppressed = overall.summary.eligible === null;
  const window = query.hours * hourMs;
  let histogram: HistogramBin[] | null = null;
  if (overall.timing) {
    const bounds = histogramBounds(window);
    histogram = bounds.map((upper) => ({ upper_ms: upper, count: 0 }));
    for (const value of overall.durations) histogram[bounds.findIndex((upper) => value <= upper)].count++;
  }
  const immatureCount = entries.filter((entry) => entry.immature).length;

  let comparison: ActivationReport["comparison"] = null;
  let status: ActivationReport["comparison_status"] = query.segments.length ? "withheld" : "off";
  if (!suppressed && query.segments.length === 2) {
    const parts = query.segments.map((segment) => ({ segment, ...summarize(entries.filter((entry) => entry.category === segment), minimum).summary }));
    const remainder = overall.summary.eligible! - parts.reduce((total, part) => total + (part.eligible ?? 0), 0);
    // Withhold the pair when either side, or the entries outside it, could be derived below the threshold.
    if (parts.every((part) => part.eligible !== null) && (remainder === 0 || remainder >= minimum)) {
      comparison = parts;
      status = "shown";
    }
  }

  const canonical = ["activation", projectId, query.start, query.end, query.start_event, query.activation_event, query.hours, ...query.segments].join("|");
  let checksum = 2166136261;
  for (const char of canonical) checksum = Math.imul(checksum ^ char.charCodeAt(0), 16777619);
  return {
    overall: { ...overall.summary, histogram }, suppressed, comparison, comparison_status: status,
    immature: suppressed || (immatureCount > 0 && immatureCount < minimum) ? null : immatureCount,
    fact: {
      id: `activation-${(checksum >>> 0).toString(16).padStart(8, "0")}`,
      project_id: projectId, query, query_version: activationQueryVersion, percentile_method: "nearest-rank",
      source_watermark: suppressed ? null : watermark, source_event_count: suppressed ? null : sourceEvents,
      ...overall.summary,
      caveats: [
        `Visitors enter on their first known ${eventLabels[query.start_event].toLowerCase()} event. Entries need ${query.hours} hours of follow-up before the report cutoff.`,
        `Timing uses the first ${eventLabels[query.activation_event].toLowerCase()} event after entry. The deadline is inclusive. Percentiles use the nearest-rank method among activated visitors.`,
        "Late arrivals and deletions can change counts. Elapsed time alone cannot establish cause.",
        ...(suppressed ? [`Counts hidden below ${minimum} eligible visitors.`] :
          overall.timing ? [] : [`Timing hidden below ${minimum} activated visitors.`]),
      ],
    },
  };
}

export function activation(events: ReceivedEvent[], query: ActivationQuery, minimum = minimumCohort, projectId = "demo-store") {
  const end = Date.parse(query.end);
  let sourceEvents = 0;
  let watermark: ReceivedEvent | undefined;
  for (const event of events) {
    if (!inWindow(event, query)) continue;
    sourceEvents++;
    if (!watermark || Date.parse(event.received_at) > Date.parse(watermark.received_at)) watermark = event;
  }
  return activationResult(activationEntries(events.filter((event) => observedAt(event) < end), query), sourceEvents,
    watermark?.received_at ?? null, query, minimum, projectId);
}

export function formatDuration(ms: number | null) {
  if (ms === null) return "—";
  if (ms < minuteMs) return `${Math.floor(ms / 1000)} sec`;
  if (ms < hourMs) return `${Math.floor(ms / minuteMs)} min`;
  if (ms < dayMs) {
    const hours = Math.floor(ms / hourMs);
    const minutes = Math.floor((ms % hourMs) / minuteMs);
    return minutes ? `${hours} hr ${minutes} min` : `${hours} hr`;
  }
  const days = Math.floor(ms / dayMs);
  const hours = Math.floor((ms % dayMs) / hourMs);
  return hours ? `${days} d ${hours} hr` : `${days} d`;
}

export function activationText(fact: ActivationFact) {
  const window = fact.query.hours % 24 ? `${fact.query.hours} hours` : `${fact.query.hours / 24} days`;
  if (fact.eligible === null) return "This entry cohort is too small to publish an activation observation.";
  const base = `${fact.activated} of ${fact.eligible} eligible visitors reached ${eventLabels[fact.query.activation_event].toLowerCase()} within ${window} of their first ${eventLabels[fact.query.start_event].toLowerCase()} (${formatRate(fact.activation_rate)}).`;
  return fact.median_ms === null ? base : `${base} Median ${formatDuration(fact.median_ms)}; 90th percentile ${formatDuration(fact.p90_ms)}.`;
}

export const formatRate = (value: number | null) => value === null ? "—" : new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 }).format(value);

export function storyText(fact: Fact) {
  if (fact.eligible === null) return "This cohort is too small to publish a conversion observation.";
  return `${fact.completed} of ${fact.eligible} eligible ${fact.query.entity}s completed all ${fact.query.steps.length} steps within ${fact.query.minutes} minutes (${formatRate(fact.conversion_rate)}).`;
}

export type ReleaseQuery = { release: string; deployed_at: string; days: number; start_event: EventName; activation_event: EventName; hours: number };
export type ReleaseWindow = ActivationSummary & { start: string; end: string; suppressed: boolean; immature: number | null; source_event_count: number | null };
export type ReleaseStatus = "compared" | "insufficient" | "collecting";
export type ReleaseReport = {
  status: ReleaseStatus; difference: number | null; pre: ReleaseWindow | null; post: ReleaseWindow | null;
  fact: {
    id: string; project_id: string; query: ReleaseQuery; query_version: "release-v1"; status: ReleaseStatus; difference: number | null;
    source_watermark: string | null; source_event_count: number | null; caveats: string[];
  };
};

export const releaseQueryVersion = "release-v1";
export const maxReleaseDays = 45;
export const releasePattern = /^[A-Za-z0-9._-]{1,64}$/;

export function releaseProblem(query: ReleaseQuery) {
  if (!releasePattern.test(query.release)) return "Use 1 to 64 letters, digits, periods, underscores or hyphens for the release.";
  if (!Number.isFinite(Date.parse(query.deployed_at))) return "Enter a valid deployment time.";
  if (query.start_event === query.activation_event) return "Choose different start and activation events.";
  if (query.hours >= query.days * 24) return "The completion window must be shorter than each comparison window.";
  return null;
}

/** Equal-length windows before and after the deployment. The deployment instant belongs to the later window. */
export function releaseWindows(query: ReleaseQuery): [ActivationQuery, ActivationQuery] {
  const deployed = Date.parse(query.deployed_at);
  const span = query.days * dayMs;
  const base = { start_event: query.start_event, activation_event: query.activation_event, hours: query.hours, segments: [] };
  const iso = (ms: number) => new Date(ms).toISOString();
  return [
    { ...base, start: iso(deployed - span), end: iso(deployed) },
    { ...base, start: iso(deployed), end: iso(deployed + span) },
  ];
}

function releaseWindow(report: ActivationReport, window: ActivationQuery): ReleaseWindow {
  const { histogram: _histogram, ...summary } = report.overall;
  void _histogram;
  return { start: window.start, end: window.end, suppressed: report.suppressed, ...summary, immature: report.immature, source_event_count: report.fact.source_event_count };
}

/** Combine the two activation reports. Shared by the browser engine and the collector API. */
export function releaseResult(query: ReleaseQuery, pre: ActivationReport | null, post: ActivationReport | null, minimum = minimumCohort, projectId = "demo-store"): ReleaseReport {
  const [before, after] = releaseWindows(query);
  const status: ReleaseStatus = !pre || !post ? "collecting" : pre.suppressed || post.suppressed ? "insufficient" : "compared";
  const difference = status === "compared" ? post!.overall.activation_rate! - pre!.overall.activation_rate! : null;
  const watermarks = [pre?.fact.source_watermark, post?.fact.source_watermark].filter((value): value is string => !!value);
  const deployed = new Date(Date.parse(query.deployed_at)).toISOString();
  const canonical = ["release", projectId, query.release, deployed, query.days, query.start_event, query.activation_event, query.hours].join("|");
  let checksum = 2166136261;
  for (const char of canonical) checksum = Math.imul(checksum ^ char.charCodeAt(0), 16777619);
  return {
    status, difference, pre: pre && releaseWindow(pre, before), post: post && releaseWindow(post, after),
    fact: {
      id: `release-${(checksum >>> 0).toString(16).padStart(8, "0")}`, project_id: projectId, query: { ...query, deployed_at: deployed },
      query_version: releaseQueryVersion, status, difference,
      source_watermark: status === "compared" ? watermarks.sort().at(-1) ?? null : null,
      source_event_count: status === "compared" ? pre!.fact.source_event_count! + post!.fact.source_event_count! : null,
      caveats: [
        `Each window is ${query.days} days. A visitor enters the window containing their first known ${eventLabels[query.start_event].toLowerCase()} event, so a visitor counted before the release is never counted after it.`,
        `Entries need ${query.hours} hours of follow-up inside their own window; later entries are excluded as still in window.`,
        "The difference is descriptive. Seasonality, traffic mix and other changes can move the metric, so it does not show that the release caused the change.",
        ...(status === "collecting" ? ["The post-release window has not ended at the report cutoff."] : []),
        ...(status === "insufficient" ? [`A window with fewer than ${minimum} eligible visitors is hidden.`] : []),
      ],
    },
  };
}

/** Compare the windows using events received up to the cutoff. */
export function releaseComparison(events: ReceivedEvent[], query: ReleaseQuery, cutoff: number, minimum = minimumCohort, projectId = "demo-store") {
  const [before, after] = releaseWindows(query);
  const pre = Date.parse(before.end) <= cutoff ? activation(events, before, minimum, projectId) : null;
  const post = pre && Date.parse(after.end) <= cutoff ? activation(events, after, minimum, projectId) : null;
  return releaseResult(query, pre, post, minimum, projectId);
}

export function releaseText(report: ReleaseReport) {
  const { query } = report.fact;
  const horizon = query.hours % 24 ? `${query.hours} ${query.hours === 1 ? "hour" : "hours"}` : query.hours === 24 ? "1 day" : `${query.hours / 24} days`;
  const metric = `${eventLabels[query.activation_event].toLowerCase()} within ${horizon} of their first ${eventLabels[query.start_event].toLowerCase()}`;
  if (report.status === "collecting") return `Release ${query.release} is still collecting data: its ${query.days}-day post-release window has not ended.`;
  if (report.status === "insufficient") return `Too few eligible visitors to compare ${metric} around release ${query.release}.`;
  const points = report.difference! * 100;
  const change = Math.abs(points) < 0.05 ? "no change" : `${points > 0 ? "up" : "down"} ${Math.abs(points).toFixed(1)} percentage points`;
  return `In the ${query.days} days after release ${query.release}, ${formatRate(report.post!.activation_rate)} of ${number(report.post!.eligible!)} visitors reached ${metric}, against ${formatRate(report.pre!.activation_rate)} of ${number(report.pre!.eligible!)} in the ${query.days} days before (${change}).`;
}

const number = (value: number) => new Intl.NumberFormat("en-US").format(value);
