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
type DemoState = { local: ReceivedEvent[]; removed: string[]; stories: Story[]; diagnostics: LocalDiagnostic[]; projects: AnalyticsProject[] };
const initial: DemoState = { local: [], removed: [], stories: [], diagnostics: [], projects: [] };
const key = "pathstory-fictional-demo-v1";
let current = initial;
let initialized = false;
const listeners = new Set<() => void>();
const fixtures = (seeded as EventEnvelope[]).map((event): ReceivedEvent => ({
  ...event, source: "synthetic", received_at: new Date(Date.parse(event.occurred_at) + 1000).toISOString(), skew_seconds: 1,
}));

function load() {
  try {
    const raw = window.localStorage.getItem(key);
    current = raw ? { ...initial, ...JSON.parse(raw) } : initial;
  } catch {
    current = initial;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!initialized) {
    initialized = true;
    load();
    queueMicrotask(() => listeners.forEach((callback) => callback()));
  }
  return () => { listeners.delete(listener); };
}

function update(state: DemoState) {
  current = state;
  try { window.localStorage.setItem(key, JSON.stringify(state)); } catch { /* Browser storage is optional. */ }
  listeners.forEach((listener) => listener());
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

export function createLocalProject(name: string, origins: string[]): AnalyticsProject {
  if (current.projects.length >= 12) throw new Error("This browser has reached its project limit.");
  const project = { id: `project-${crypto.randomUUID().replaceAll("-", "")}`, name, allowed_origins: origins, demo: false };
  update({ ...current, projects: [...current.projects, project] });
  return project;
}

export function updateLocalOrigins(id: string, origins: string[]) {
  update({ ...current, projects: current.projects.map((project) => project.id === id ? { ...project, allowed_origins: origins } : project) });
}

export function acceptDemo(batch: EventEnvelope[], project = demoProject.id): Promise<Acknowledgement[]> {
  const ids = new Set(current.local.map((event) => event.event_id));
  const additions: ReceivedEvent[] = [];
  const results = batch.map((event): Acknowledgement => {
    if (!validEnvelope(event)) return { status: "rejected", reason: "schema_mismatch" };
    if (event.project_id !== project || (project !== demoProject.id && !current.projects.some((item) => item.id === project))) return { status: "rejected", reason: "project_mismatch" };
    if (current.removed.includes(subjectKey(project, event.anonymous_id))) return { status: "rejected", reason: "subject_deleted" };
    if (current.local.length + additions.length >= 2000) return { status: "rejected", reason: "local_demo_limit" };
    if (ids.has(event.event_id)) return { status: "duplicate", reason: "duplicate_event_id" };
    ids.add(event.event_id);
    const now = new Date();
    additions.push({ ...event, source: "synthetic", received_at: now.toISOString(),
      skew_seconds: Math.trunc((now.getTime() - Date.parse(event.occurred_at)) / 1000) });
    return { status: "accepted" };
  });
  update({ ...current, local: [...current.local, ...additions] });
  return Promise.resolve(results);
}

export function recordDiagnostic(item: Diagnostic, project = demoProject.id) {
  if (item.status !== "rejected" && item.status !== "duplicate" && item.status !== "dropped") return;
  update({ ...current, diagnostics: [{ status: item.status, reason: item.reason, project }, ...current.diagnostics].slice(0, 25) });
}

export function resetDemo() {
  update({ ...current,
    local: current.local.filter((event) => event.project_id !== demoProject.id),
    removed: current.removed.filter((subject) => subject.includes(":")),
    stories: current.stories.filter((story) => story.fact.project_id !== demoProject.id),
    diagnostics: current.diagnostics.filter((item) => item.project && item.project !== demoProject.id),
  });
}

export function deleteDemoSubject(subject: string, project = demoProject.id) {
  const linked = new Set([subject]);
  for (const event of current.local) if (event.project_id === project && event.user_id === subject) linked.add(event.anonymous_id);
  const affected = demoEvents(current, project).filter((event) => linked.has(event.anonymous_id));
  update({ ...current, removed: [...new Set([...current.removed, ...[...linked].map((id) => subjectKey(project, id))])],
    local: current.local.filter((event) => event.project_id !== project || !linked.has(event.anonymous_id)),
    stories: current.stories.filter((story) => story.fact.project_id !== project || !affected.some((event) => inWindow(event, story.fact.query))) });
  return affected.length;
}

export function localJourneys(state: DemoState, id: string) {
  return sessionize(demoEvents(state).filter((event) => event.anonymous_id === id));
}

export function pinDemo(fact: Fact, annotation: string) {
  if (fact.eligible === null) throw new Error("Cohort is below the publication threshold");
  if (current.stories.filter((story) => story.fact.project_id === fact.project_id).length >= 50) throw new Error("Story limit reached");
  const story = { id: crypto.randomUUID(), fact, annotation: annotation.trim(), created_at: new Date().toISOString() };
  update({ ...current, stories: [story, ...current.stories] });
  return story;
}
