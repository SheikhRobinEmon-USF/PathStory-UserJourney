import { validProperties, type EventEnvelope, type EventName, type EventProperties } from "@pathstory/contracts";
export type { EventEnvelope, EventName, EventProperties } from "@pathstory/contracts";

export type Consent = "granted" | "denied";
export type Delivery = "accepted" | "duplicate" | "rejected";
export type Diagnostic = { status: Delivery | "queued" | "dropped" | "retry"; reason?: string; event?: EventEnvelope };
export type Acknowledgement = { status: Delivery; reason?: string };
type Options = {
  projectId: string;
  endpoint: string;
  consent?: Consent;
  allowedEvents: readonly EventName[];
  allowIdentify?: boolean;
  flushIntervalMs?: number;
  transport?: (batch: EventEnvelope[], signal: AbortSignal) => Promise<Acknowledgement[]>;
  onDiagnostic?: (diagnostic: Diagnostic) => void;
};

const limit = 100;
const batchSize = 25;
const maxAttempts = 3;
const sessionGap = 30 * 60 * 1000;
type FlushRun = { promise: Promise<void>; controller?: AbortController };

export function createPathStory(options: Options) {
  let consent = options.consent ?? "denied";
  let queue: EventEnvelope[] = [];
  let anonymousId: string | undefined;
  let sessionId: string | undefined;
  let userId: string | undefined;
  let lastActivity = 0;
  let lastPage: string | undefined;
  let pending: FlushRun | undefined;
  let retryAt = 0;
  let disposed = false;
  let attempts = new Map<string, number>();
  const allowed = new Set(options.allowedEvents);
  function report(status: Diagnostic["status"], reason?: string, event?: EventEnvelope) {
    try {
      options.onDiagnostic?.({ status, reason, event: event && structuredClone(event) });
    } catch {
      // Keep observer code isolated from delivery state.
    }
  }

  const transport = options.transport ?? (async (batch, signal) => {
    const response = await fetch(options.endpoint, {
      method: "POST",
      body: JSON.stringify({ events: batch }),
      headers: { "Content-Type": "text/plain" },
      credentials: "omit",
      cache: "no-store",
      signal,
      keepalive: true,
    });
    if ([400, 403, 413, 422].includes(response.status)) {
      return batch.map(() => ({ status: "rejected", reason: `Collector rejected batch (${response.status})` }));
    }
    if (!response.ok) throw new Error("Collector unavailable");
    const result = await response.json();
    return result?.results as Acknowledgement[];
  });

  function reset() {
    pending?.controller?.abort();
    pending = undefined;
    queue = [];
    attempts = new Map();
    retryAt = 0;
    anonymousId = sessionId = userId = lastPage = undefined;
    lastActivity = 0;
  }

  function track<K extends EventName>(eventName: K, properties: EventProperties[K]) {
    if (consent !== "granted" || disposed) return false;
    if (!allowed.has(eventName) || !validProperties(eventName, properties)) {
      report("rejected", "Event or properties are outside the tracking plan");
      return false;
    }
    if (queue.length >= limit) {
      report("dropped", "Queue is full");
      return false;
    }
    const now = Date.now();
    anonymousId ??= `anon-${crypto.randomUUID()}`;
    if (!sessionId || now - lastActivity >= sessionGap) sessionId = `session-${crypto.randomUUID()}`;
    lastActivity = now;
    const event = {
      schema_version: "1.0",
      event_id: crypto.randomUUID(),
      project_id: options.projectId,
      anonymous_id: anonymousId,
      session_id: sessionId,
      ...(userId ? { user_id: userId } : {}),
      event_name: eventName,
      occurred_at: new Date(now).toISOString(),
      properties: { ...properties },
      consent_category: "analytics",
    } as EventEnvelope;
    queue.push(event);
    report("queued", undefined, event);
    if (queue.length >= batchSize) void flush();
    return true;
  }

  function flush(): Promise<void> {
    if (pending) return pending.promise;
    if (disposed || consent !== "granted" || !queue.length || Date.now() < retryAt) return Promise.resolve();
    const run: FlushRun = {
      promise: Promise.resolve().then(() => drain(run)).finally(() => {
        if (pending === run) pending = undefined;
      }),
    };
    pending = run;
    return run.promise;
  }

  async function drain(run: FlushRun) {
    for (let sent = 0; pending === run && queue.length && sent < limit;) {
      const controller = new AbortController();
      run.controller = controller;
      const batch = queue.slice(0, Math.min(batchSize, limit - sent));
      const timeout = setTimeout(() => controller.abort(), 8000);
      const canceled = new Promise<never>((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(new Error("Delivery canceled")), { once: true });
      });

      let results: Acknowledgement[];
      try {
        results = await Promise.race([canceled, transport(batch, controller.signal)]);
        if (!Array.isArray(results) || results.length !== batch.length ||
          results.some((item) => !item || !["accepted", "duplicate", "rejected"].includes(item.status))) {
          throw new Error("Invalid acknowledgement");
        }
      } catch {
        if (pending === run) deferBatch(run, batch);
        return;
      } finally {
        clearTimeout(timeout);
        run.controller = undefined;
      }

      if (pending !== run) return;
      queue.splice(0, batch.length);
      retryAt = 0;
      sent += batch.length;
      for (const [index, event] of batch.entries()) {
        if (pending !== run) return;
        attempts.delete(event.event_id);
        report(results[index].status, results[index].reason, event);
      }
    }
  }

  function deferBatch(run: FlushRun, batch: EventEnvelope[]) {
    const dropped = new Set<string>();
    let delay = 0;
    for (const event of batch) {
      const count = (attempts.get(event.event_id) ?? 0) + 1;
      if (count >= maxAttempts) {
        attempts.delete(event.event_id);
        dropped.add(event.event_id);
      } else {
        attempts.set(event.event_id, count);
        delay = Math.max(delay, 500 * 2 ** (count - 1));
      }
    }
    queue = queue.filter((event) => !dropped.has(event.event_id));
    retryAt = Date.now() + delay;
    for (const event of batch) {
      if (pending !== run) return;
      if (dropped.has(event.event_id)) report("dropped", "Retry budget exhausted", event);
      else report("retry", "Delivery failed", event);
    }
  }

  function onVisibility() {
    if (document.visibilityState === "hidden") void flush();
  }

  const timer = typeof document === "undefined" ? undefined : setInterval(() => void flush(), Math.max(500, options.flushIntervalMs ?? 4000));
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);

  return {
    track,
    flush,
    reset,
    setConsent(next: Consent) {
      consent = next;
      if (next !== "granted") reset();
    },
    page({ route }: { route: string }) {
      const pathname = route.split(/[?#]/, 1)[0];
      if (pathname === lastPage) return false;
      const tracked = track("page_viewed", { route: pathname as EventProperties["page_viewed"]["route"] });
      if (tracked) lastPage = pathname;
      return tracked;
    },
    identify(id: string) {
      if (disposed || consent !== "granted" || !options.allowIdentify || !/^person-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) return false;
      userId = id;
      return true;
    },
    dispose() {
      disposed = true;
      reset();
      clearInterval(timer);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
    },
  };
}
