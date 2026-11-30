import { useSyncExternalStore } from "react";
import { validEnvelope } from "@pathstory/contracts";
import type { Acknowledgement, Diagnostic, EventEnvelope } from "@pathstory/web";
import { inWindow, sessionize, type Fact, type ReceivedEvent, type Story } from "../../../packages/analytics";
import seeded from "../../../fixtures/synthetic_events.json";
import { demoProject, type AnalyticsProject } from "./navigation";

export const profiles = [
  { id: "anon-00001", label: "Studio shopper A" },
  { id: "anon-00004", label: "Studio shopper B" },
  { id: "anon-00007", label: "Studio shopper C" },
];
type LocalDiagnostic = Diagnostic & { project?: string };
export type TestReceipt = Pick<ReceivedEvent, "event_id" | "event_name" | "project_id" | "schema_version" | "occurred_at" | "received_at" | "properties" | "consent_category">;
type DemoState = { local: ReceivedEvent[]; removed: string[]; stories: Story[]; diagnostics: LocalDiagnostic[]; projects: AnalyticsProject[]; testReceipts: TestReceipt[] };
const initial: DemoState = { local: [], removed: [], stories: [], diagnostics: [], projects: [], testReceipts: [] };
const testReceiptLifetime = 24 * 60 * 60 * 1000;
const testReceiptLimit = 20;
const key = "pathstory-fictional-demo-v1";
let current = initial;
let storedSnapshot: string | null | undefined;
let memoryOnly = false;
const listeners = new Set<() => void>();
const fixtures = (seeded as EventEnvelope[]).map((event): ReceivedEvent => ({
  ...event, source: "synthetic", received_at: new Date(Date.parse(event.occurred_at) + 1000).toISOString(), skew_seconds: 1,
}));

function load() {
  if (memoryOnly) return;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === storedSnapshot) return;
    storedSnapshot = raw;
    const saved = raw ? JSON.parse(raw) : {};
    current = {
      local: Array.isArray(saved?.local) ? saved.local : [],
      removed: Array.isArray(saved?.removed) ? saved.removed : [],
      stories: Array.isArray(saved?.stories) ? saved.stories : [],
      diagnostics: Array.isArray(saved?.diagnostics) ? saved.diagnostics : [],
      projects: Array.isArray(saved?.projects) ? saved.projects : [],
      testReceipts: Array.isArray(saved?.testReceipts) ? saved.testReceipts.filter((receipt: TestReceipt) => receipt && Date.parse(receipt.received_at) > Date.now() - testReceiptLifetime) : [],
    };
  } catch {
    if (current === initial) current = { ...initial };
  }
}

function notify() {
  listeners.forEach((callback) => callback());
}

function onStorage(event: StorageEvent) {
  if (event.key !== key && event.key !== null) return;
  load();
  notify();
}

function subscribe(listener: () => void) {
  if (!listeners.size) {
    load();
    window.addEventListener("storage", onStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener("storage", onStorage);
  };
}

function update<T>(change: (state: DemoState) => [DemoState, T], signal?: AbortSignal): Promise<T> {
  function commit() {
    signal?.throwIfAborted();
    load();
    const [next, result] = change(current);
    const snapshot = JSON.stringify(next);
    current = next;
    try {
      window.localStorage.setItem(key, snapshot);
      storedSnapshot = snapshot;
      memoryOnly = false;
    } catch {
      memoryOnly = true;
    }
    notify();
    return result;
  }

  // Browsers that share this origin serialize the read and write with the same lock.
  return navigator.locks ? navigator.locks.request(key, { signal }, commit) : Promise.resolve().then(commit);
}

export const useDemo = () => useSyncExternalStore(subscribe, () => current, () => initial);

function subjectKey(project: string, subject: string) {
  return project === demoProject.id ? subject : `${project}:${subject}`;
}

export function demoEvents(state: DemoState, project = demoProject.id) {
  const events = state.local.filter((event) => event.project_id === project);
  return (project === demoProject.id ? [...fixtures, ...events] : events)
    .filter((event) => !state.removed.includes(subjectKey(project, event.anonymous_id)));
}

export function createLocalProject(name: string, origins: string[]): Promise<AnalyticsProject> {
  return update((state) => {
    if (state.projects.length >= 12) throw new Error("This browser has reached its project limit.");
    const project = { id: `project-${crypto.randomUUID().replaceAll("-", "")}`, name, allowed_origins: origins, demo: false };
    return [{ ...state, projects: [...state.projects, project] }, project];
  });
}

export function updateLocalOrigins(id: string, origins: string[]) {
  return update((state) => [{
    ...state, projects: state.projects.map((project) => project.id === id ? { ...project, allowed_origins: origins } : project),
  }, undefined]);
}

export function acceptDemo(batch: EventEnvelope[], project = demoProject.id, signal?: AbortSignal): Promise<Acknowledgement[]> {
  return update((state) => {
    const ids = new Set(state.local.map((event) => event.event_id));
    const additions: ReceivedEvent[] = [];
    const results = batch.map((event): Acknowledgement => {
      if (!validEnvelope(event)) return { status: "rejected", reason: "schema_mismatch" };
      if (event.project_id !== project || (project !== demoProject.id && !state.projects.some((item) => item.id === project))) return { status: "rejected", reason: "project_mismatch" };
      if (state.removed.includes(subjectKey(project, event.anonymous_id))) return { status: "rejected", reason: "subject_deleted" };
      if (ids.has(event.event_id)) return { status: "duplicate", reason: "duplicate_event_id" };
      if (state.local.length + additions.length >= 2000) return { status: "rejected", reason: "local_demo_limit" };
      ids.add(event.event_id);
      const now = new Date();
      additions.push({ ...event, source: "synthetic", received_at: now.toISOString(),
        skew_seconds: Math.trunc((now.getTime() - Date.parse(event.occurred_at)) / 1000) });
      return { status: "accepted" };
    });
    return [{ ...state, local: [...state.local, ...additions] }, results];
  }, signal);
}

export function demoTestReceipt(state: DemoState, project: string, eventId: string) {
  const cutoff = Date.now() - testReceiptLifetime;
  return state.testReceipts.find((receipt) =>
    receipt.project_id === project && receipt.event_id === eventId && Date.parse(receipt.received_at) > cutoff,
  ) ?? null;
}

export function acceptDemoTest(batch: EventEnvelope[], project: string, signal?: AbortSignal): Promise<Acknowledgement[]> {
  return update<Acknowledgement[]>((state) => {
    const event = batch[0];
    if (batch.length !== 1) return [state, batch.map(() => ({ status: "rejected", reason: "invalid_setup_event" }))];
    if (!validEnvelope(event)) return [state, [{ status: "rejected", reason: "schema_mismatch" }]];
    if (event.project_id !== project || (project !== demoProject.id && !state.projects.some((item) => item.id === project))) {
      return [state, [{ status: "rejected", reason: "project_mismatch" }]];
    }
    if (event.event_name !== "app_opened" || "user_id" in event) {
      return [state, [{ status: "rejected", reason: "invalid_setup_event" }]];
    }
    if (demoTestReceipt(state, project, event.event_id)) return [state, [{ status: "duplicate", reason: "duplicate_event_id" }]];
    const now = Date.now();
    const active = state.testReceipts.filter((receipt) => Date.parse(receipt.received_at) > now - testReceiptLifetime);
    const receipt: TestReceipt = {
      project_id: project, event_id: event.event_id, event_name: event.event_name, schema_version: event.schema_version,
      occurred_at: event.occurred_at, received_at: new Date(now).toISOString(), properties: event.properties,
      consent_category: event.consent_category,
    };
    const others = active.filter((item) => item.project_id !== project);
    const recent = active.filter((item) => item.project_id === project).slice(0, testReceiptLimit - 1);
    return [{ ...state, testReceipts: [receipt, ...recent, ...others] }, [{ status: "accepted" }]];
  }, signal);
}

export async function recordDiagnostic(item: Diagnostic, project = demoProject.id) {
  if (item.status !== "rejected" && item.status !== "duplicate" && item.status !== "dropped") return;
  await update((state) => [{
    ...state, diagnostics: [{ status: item.status, reason: item.reason, project }, ...state.diagnostics].slice(0, 25),
  }, undefined]);
}

export function resetDemo() {
  return update((state) => [{
    ...state,
    local: state.local.filter((event) => event.project_id !== demoProject.id),
    removed: state.removed.filter((subject) => subject.includes(":")),
    stories: state.stories.filter((story) => story.fact.project_id !== demoProject.id),
    diagnostics: state.diagnostics.filter((item) => item.project && item.project !== demoProject.id),
    testReceipts: state.testReceipts.filter((receipt) => receipt.project_id !== demoProject.id),
  }, undefined]);
}

export function deleteDemoSubject(subject: string, project = demoProject.id) {
  return update((state) => {
    const linked = new Set([subject]);
    for (const event of state.local) if (event.project_id === project && event.user_id === subject) linked.add(event.anonymous_id);
    const affected = demoEvents(state, project).filter((event) => linked.has(event.anonymous_id));
    return [{ ...state, removed: [...new Set([...state.removed, ...[...linked].map((id) => subjectKey(project, id))])],
      local: state.local.filter((event) => event.project_id !== project || !linked.has(event.anonymous_id)),
      stories: state.stories.filter((story) => story.fact.project_id !== project || !affected.some((event) => inWindow(event, story.fact.query))),
    }, affected.length];
  });
}

export function localJourneys(state: DemoState, id: string) {
  return sessionize(demoEvents(state).filter((event) => event.anonymous_id === id));
}

export function pinDemo(fact: Fact, annotation: string) {
  return update((state) => {
    if (fact.eligible === null) throw new Error("Cohort is below the publication threshold");
    if (state.stories.filter((story) => story.fact.project_id === fact.project_id).length >= 50) throw new Error("Story limit reached");
    const story = { id: crypto.randomUUID(), fact, annotation: annotation.trim(), created_at: new Date().toISOString() };
    return [{ ...state, stories: [story, ...state.stories] }, story];
  });
}
