"use client";

import { ArrowRight, BadgeCheck, Braces, Check, ChevronRight, Clipboard, Code2, LockKeyhole, Play, Radio, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createPathStory, type Acknowledgement } from "@pathstory/web";
import { trackingPlan } from "@pathstory/contracts";
import { eventLabels, type ReceivedEvent, type Session } from "../../../packages/analytics";
import { api, useReport, type Connection } from "./api";
import { acceptDemoTest, deleteDemoSubject, demoTestReceipt, localJourneys, profiles, resetDemo, updateLocalOrigins, useDemo, type TestReceipt } from "./demo";
import { demoProject, parseOrigins, reportLink, sdkLink, type AnalyticsProject } from "./navigation";
import type { ReportProps } from "./reports";
import { date, Empty, Heading, icons, Notice, Pending } from "./ui";

type Stream = { events: ReceivedEvent[]; next_cursor: string | null; diagnostics: { id: string; status: string; reason?: string; received_at?: string }[] };
type EventsProps = ReportProps & { refreshStream: () => void };

export function Events(props: EventsProps) {
  const params = useSearchParams();
  const testReceipt = params.get("testReceipt");
  if (testReceipt) return <SetupReceipt key={testReceipt} {...props} receipt={testReceipt} />;
  const receipt = params.get("receipt");
  return <EventStream key={receipt} {...props} receipt={receipt} />;
}

function SetupReceipt({ project, connection, refresh, receipt }: EventsProps & { receipt: string }) {
  const demo = useDemo();
  const validId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(receipt);
  const report = useReport<TestReceipt | null>(
    validId && connection?.role !== "viewer" ? connection : null,
    `/projects/${project}/test-receipts/${encodeURIComponent(receipt)}`,
    connection || !validId ? null : demoTestReceipt(demo, project, receipt), undefined, refresh,
  );
  const unavailable = "This test receipt has expired or is unavailable in the current project.";
  const missing = !report.loading && (!report.error || report.error === "Test receipt has expired or is unavailable") && !report.data;
  return <>
    <Heading title="Event debugger" description="Verify what the setup test accepted for this project." />
    <section className="surface">
      <div className="section-bar"><div><h2>Test receipt</h2><p>Setup tests are excluded from analytics.</p></div>
        <Link className="button quiet" href={reportLink(project, "events")}>All events</Link></div>
      {missing ? <Empty>{unavailable}</Empty> : <Pending report={report} />}
      {report.data && <EventDetail event={report.data} test />}
    </section>
  </>;
}

function EventStream({ events, project, connection, refresh, refreshStream, receipt }: EventsProps & { receipt: string | null }) {
  const demo = useDemo();
  const [page, setPage] = useState(0);
  const [cursor, setCursor] = useState<string[]>([]);
  const [selected, setSelected] = useState<string>();
  const [tab, setTab] = useState<"events" | "diagnostics">("events");
  const sorted = [...events].sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at) || b.event_id.localeCompare(a.event_id));
  const params = new URLSearchParams({ limit: "20" });
  if (cursor.length) params.set("cursor", cursor.at(-1)!);
  if (receipt) params.set("receipt", receipt);
  const report = useReport<Stream>(connection, `/projects/${project}/events?${params}`, {
    events: receipt ? sorted.filter((event) => event.event_id === receipt) : sorted.slice(page * 20, (page + 1) * 20),
    next_cursor: !receipt && (page + 1) * 20 < sorted.length ? "next" : null,
    diagnostics: receipt ? [] : demo.diagnostics.filter((item) => (item.project ?? demoProject.id) === project).map((item, index) => ({ ...item, id: String(index) })),
  }, undefined, refresh);
  const stream = report.data;
  const rows = receipt ? stream?.events.filter((event) => event.event_id === receipt) : stream?.events;
  const item = rows?.find((event) => event.event_id === selected) ?? rows?.[0];
  const previous = connection ? cursor.length > 0 : page > 0;
  function navigate(direction: 1 | -1) {
    setSelected(undefined);
    if (connection) {
      if (direction === -1) setCursor(cursor.slice(0, -1));
      else if (stream?.next_cursor) setCursor([...cursor, stream.next_cursor]);
    } else setPage(Math.max(0, page + direction));
  }
  return <>
    <Heading title="Event debugger" description="Inspect the tracking contract, delivery status, and source of an event." />
    <section className="surface">
      <div className="section-bar"><div><h2>Collector stream</h2><p>{receipt ? "Showing a single event receipt." : "Most recent receipts first."}</p></div>
        <div className="button-row">
          {receipt && <Link className="button quiet" href={reportLink(project, "events")}>All events</Link>}
          {connection && !receipt && <button className="button quiet" type="button" disabled={report.loading} onClick={() => {
            setCursor([]);
            setSelected(undefined);
            refreshStream();
          }}><RefreshCw size={16} /> Refresh events</button>}
          <Link className="button quiet" href={`${sdkLink(project)}#verify-collection`}><Radio size={16} /> Send a test event</Link>
        </div></div>
      {!receipt && <div className="switcher" aria-label="Collector stream view"><button aria-pressed={tab === "events"} onClick={() => setTab("events")}>Accepted events</button>
        <button aria-pressed={tab === "diagnostics"} onClick={() => { setTab("diagnostics"); setCursor([]); }}>Diagnostics</button></div>}
      <Pending report={report} />
      {stream && (tab === "events" ? item ? <div className="inspector-grid">
        <div><div className="table-scroll"><table><caption className="sr-only">Accepted events by receipt time</caption><thead><tr><th scope="col">Event</th><th scope="col">Received in UTC</th><th scope="col">Source</th></tr></thead><tbody>
          {rows?.map((event) => { const Icon = icons[event.event_name]; return <tr key={event.event_id} className={item.event_id === event.event_id ? "active-row" : ""}><td>
            <button className="table-select" aria-pressed={item.event_id === event.event_id} onClick={() => setSelected(event.event_id)}><Icon size={16} />{eventLabels[event.event_name]}</button>
          </td><td>{date(event.received_at, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle:"h23" })}</td><td><span className="source-tag">{event.source}</span></td></tr>; })}
        </tbody></table></div>
        {!receipt && <div className="pagination"><button className="button quiet" onClick={() => navigate(-1)} disabled={!previous}>Previous</button>
          <span>Page {connection ? cursor.length + 1 : page + 1}</span><button className="button quiet" onClick={() => navigate(1)} disabled={!stream.next_cursor}>Next</button></div>}</div>
        <EventDetail event={item} />
      </div> : <Empty>{receipt ? "This receipt is unavailable in the current project." : "No accepted events yet. Send a test event to verify collection."}</Empty> :
        stream.diagnostics.length ? <div className="table-scroll"><table><caption>Bounded diagnostics with payloads omitted</caption><thead><tr><th scope="col">Status</th><th scope="col">Reason</th><th scope="col">Receipt</th></tr></thead>
          <tbody>{stream.diagnostics.map((diagnostic) => <tr key={diagnostic.id}><td>{diagnostic.status}</td><td>
            <div className="diagnostic-reason"><strong>{diagnostic.reason ? diagnosticHints[diagnostic.reason] ?? "Delivery issue" : "Delivery issue"}</strong><code>{diagnostic.reason}</code></div>
          </td><td>{diagnostic.received_at ?? "Local simulator"}</td></tr>)}</tbody></table></div> :
          <Empty>No rejections or duplicates recorded.</Empty>)}
    </section>
  </>;
}

const diagnosticHints: Record<string, string> = {
  duplicate_event_id: "This event ID was already accepted.",
  schema_mismatch: "Check the event name, properties, and schema version against the tracking plan.",
  project_mismatch: "Check that the SDK uses the correct project ID.",
  subject_deleted: "This subject was deleted from the project.",
  local_demo_limit: "The browser workspace has reached its event limit.",
  event_too_late: "The event occurred outside the collector’s acceptance window.",
  future_clock_skew: "Check the source device’s clock.",
  invalid_browser_identifier: "Reset the SDK’s anonymous browser identifier.",
  invalid_identified_subject: "Check the application’s pseudonymous subject identifier.",
  invalid_timestamp_or_identifier: "Check the timestamp and identifiers in the SDK envelope.",
  malformed_event: "Check that the SDK sends a valid JSON envelope.",
  event_too_large: "Send only the properties required by the tracking plan.",
};

function EventDetail({ event, test = false }: { event: ReceivedEvent | TestReceipt; test?: boolean }) {
  const { received_at, ...payload } = event;
  const source = "source" in event ? event.source : "setup";
  const skewSeconds = "skew_seconds" in event ? event.skew_seconds : Math.trunc((Date.parse(received_at) - Date.parse(event.occurred_at)) / 1000);
  const fields = Object.entries(event.properties);
  return <aside className="event-detail"><div className="eyebrow"><BadgeCheck size={16} /> Accepted</div><h3>{eventLabels[event.event_name]}</h3><code>{event.event_name}</code>
    <dl><dt>Tracking plan</dt><dd>{event.schema_version}</dd><dt>Occurred (UTC)</dt><dd>{event.occurred_at}</dd><dt>Received (UTC)</dt><dd>{received_at}</dd><dt>Receipt delay / skew</dt><dd>{skewSeconds ?? 0}s</dd>
    <dt>Source</dt><dd>{source === "setup" ? "Tracking setup" : source === "browser" ? "Browser · self-reported consent" : "Fictional demo"}</dd><dt>Event ID</dt><dd>{event.event_id}</dd></dl>
    <h4>Accepted properties</h4>
    {fields.length ? <dl className="event-properties">{fields.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{String(value)}</dd></div>)}</dl> : <p className="muted">This event has no properties.</p>}
    <details className="raw-envelope" open><summary>{test ? "Receipt metadata" : "Raw envelope"}</summary><pre><code>{JSON.stringify(payload, (key, value) => key === "source" || key === "skew_seconds" ? undefined : value, 2)}</code></pre></details>
  </aside>;
}

export function People({ connection, project, refresh }: ReportProps) {
  const demo = useDemo();
  const list = useReport(connection, `/projects/${project}/people`, project === demoProject.id ? profiles.filter((profile) => !demo.removed.includes(profile.id)) : [], undefined, refresh);
  const [selected, select] = useState("");
  const active = list.data?.find((item) => item.id === selected) ?? list.data?.[0];
  return <>
    <Heading title="People" description="Review event sequences for fictional profiles with explicit demo consent." />
    <section className="surface"><div className="section-bar"><div><h2>Consented demo profiles</h2><p>Browser identifiers are pseudonymous. Live visitor timelines are unavailable.</p></div><LockKeyhole size={18} className="muted" /></div>
      <Pending report={list} />
      {list.data && (active ? <div className="people-grid"><div className="people-list">{list.data.map((profile) =>
        <button key={profile.id} aria-pressed={active.id === profile.id} onClick={() => select(profile.id)}><span><strong>{profile.label}</strong><small>{profile.id}</small></span><ChevronRight size={15} /></button>)}</div>
        <Timeline key={active.id} id={active.id} project={project} connection={connection} refresh={refresh} /></div> :
        <Empty>No eligible fictional profiles are available.</Empty>)}
    </section>
  </>;
}

function Timeline({ id, project, connection, refresh }: Pick<ReportProps, "project" | "connection" | "refresh"> & { id: string }) {
  const demo = useDemo();
  const result = useReport<Session[]>(connection, `/projects/${project}/sessions/${id}`, localJourneys(demo, id), undefined, refresh);
  return <div className="timeline"><Pending report={result} />{result.data?.map((session) => <article key={session.id}><h3>{date(session.events[0].occurred_at)} · session</h3>
    <ol>{session.events.map((event) => { const Icon = icons[event.event_name]; return <li key={event.event_id}><span><Icon size={15} /></span><div>
      <strong>{eventLabels[event.event_name]}</strong><small>{date(event.occurred_at, { hour: "2-digit", minute: "2-digit", hourCycle:"h23" })} UTC</small>
    </div></li>; })}</ol></article>)}</div>;
}

export function Settings({ connection, project, refresh, changed }: ReportProps & { changed: () => void }) {
  const demo = useDemo();
  const [subject, setSubject] = useState("");
  const [message, feedback] = useState<{ text: string; error?: boolean }>();
  const [busy, setBusy] = useState(false);
  const plan = useReport(connection, `/projects/${project}/tracking-plan`, { plan: trackingPlan, origins: demo.projects.find((item) => item.id === project)?.allowed_origins ?? [], retention_days: 30, minimum_cohort: 5 }, undefined, refresh);
  const options = project === demoProject.id ? profiles.filter((item) => !demo.removed.includes(item.id)) : [];
  const canWrite = !connection || connection.role === "admin";
  async function erase() {
    if (!/^(?:anon|person)-[a-z0-9-]{1,60}$/.test(subject.trim())) return;
    if (!window.confirm(`Delete all eligible records for ${subject.trim()}?`)) return;
    setBusy(true);
    try {
      const count = connection ? (await api<{ deleted_events: number }>(`/projects/${project}/privacy/delete`, connection, { subject: subject.trim() })).deleted_events : await deleteDemoSubject(subject.trim(), project);
      feedback({ text: `Deletion complete. ${count} ${count === 1 ? "event" : "events"} removed; reports recomputed.` });
      setSubject("");
      changed();
    } catch (error) { feedback({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  }
  async function reset() {
    if (!window.confirm("Restore the original fictional dataset and clear saved demo activity?")) return;
    setBusy(true);
    try {
      if (connection) await api(`/projects/${project}/demo/reset`, connection, {});
      else await resetDemo();
      feedback({ text: "The original demo dataset was restored." });
      setSubject("");
      changed();
    } catch (error) { feedback({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  }
  return <>
    <Heading title="Privacy & settings" description="Review consent controls, allowed event properties, and data removal." />
    <section className="surface"><div className="section-bar"><div><h2>Data controls</h2><p>Project identifier <code>{project}</code></p></div><ShieldCheck size={20} className="muted" /></div><Pending report={plan} />
      {plan.data && <div className="governance-grid"><div><h3>Consent</h3><p>Analytics begin after an explicit opt-in. The sample store stops tracking and clears its queued events on withdrawal.</p><Link className="text-link" href={project === demoProject.id ? "/sample-store/" : sdkLink(project)}>{project === demoProject.id ? "Open sample consent controls" : "Open tracking setup"} <ArrowRight size={14} /></Link></div>
        <div><h3>Retention</h3><p>{connection ? `Browser data expires after ${plan.data.retention_days} days. Fictional fixtures remain until deletion or reset.` : "Fictional interactions stay in this browser until deletion or reset."}</p><p>Group reports use a minimum of {plan.data.minimum_cohort} eligible subjects.</p></div>
        <div><h3>Collector origins</h3>{plan.data.origins.length ? <ul>{plan.data.origins.map((origin) => <li key={origin}><code>{origin}</code></li>)}</ul> : <p>The seeded workspace uses a local collector simulation.</p>}</div></div>}
    </section>
    <section className="surface"><div className="section-bar"><div><h2>Delete subject data</h2><p>Removes linked events, consent records, timelines, and affected saved stories.</p></div><Trash2 size={19} className="muted" /></div>
      <div className="editor-body settings-actions"><label>Subject identifier<input value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={65} placeholder="anon-…" list="pathstory-demo-subjects" /></label>
        <datalist id="pathstory-demo-subjects">{options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</datalist>
        <button className="button danger" disabled={busy || !canWrite || !/^(?:anon|person)-[a-z0-9-]{1,60}$/.test(subject.trim())} onClick={() => void erase()}>Delete subject</button>
        {project === "demo-store" && <button className="button quiet" disabled={busy || !canWrite} onClick={() => void reset()}><RefreshCw size={15} /> Reset demo</button>}</div>
      {message && <Notice type={message.error ? "error" : "success"}>{message.text}</Notice>}
    </section>
    <section className="surface"><div className="section-bar"><div><h2>Tracking plan</h2><p>Schema {trackingPlan.version} · strict property allowlist</p></div><Braces size={19} className="muted" /></div>
      <TrackingPlanTable />
    </section>
  </>;
}

function TrackingPlanTable() {
  return <div className="table-scroll" tabIndex={0} role="region" aria-label="Accepted events and properties">
    <table><caption className="sr-only">Tracking plan {trackingPlan.version}</caption><thead><tr><th scope="col">Event</th><th scope="col">Required properties</th></tr></thead>
      <tbody>{Object.entries(trackingPlan.events).map(([name, rule]) => <tr key={name}>
        <th scope="row"><code>{name}</code></th><td>{Object.keys(rule.properties).join(", ") || "None"}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function integrationCode(project: AnalyticsProject, endpoint: string) {
  return `import { createPathStory } from "@pathstory/web";

const analytics = createPathStory({
  projectId: ${JSON.stringify(project.id)},
  endpoint: ${JSON.stringify(`${endpoint}/v1/collect`)},
  consent: "denied",
  allowedEvents: ["app_opened", "signup_started", "signup_completed"]
});

// Pass the user's choice from your application's consent handler.
async function onAnalyticsConsentChanged(granted: boolean) {
  analytics.setConsent(granted ? "granted" : "denied");
  if (granted) {
    analytics.track("app_opened", {});
    await analytics.flush();
  }
}
`;
}

export function SDK({ project, connection, onChange }: { project: AnalyticsProject; connection: Connection | null; onChange: () => void }) {
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const [receipt, setReceipt] = useState<string>();
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const snippet = integrationCode(project, connection?.endpoint ?? (project.demo ? "http://localhost:8000" : "https://analytics.example.com"));
  const canVerify = connection?.role !== "viewer";
  const canSend = !connection || project.allowed_origins.includes(typeof window === "undefined" ? "" : window.location.origin);

  async function copy() {
    try { await navigator.clipboard.writeText(snippet); setCopied(true); }
    catch { setCopied(false); }
  }

  async function send() {
    setSending(true);
    setReceipt(undefined);
    setFeedback(undefined);
    const path = `/projects/${project.id}/test-receipts`;
    const client = createPathStory({
      projectId: project.id, endpoint: `${connection?.endpoint ?? ""}/v1${path}`, allowedEvents: ["app_opened"],
      transport: async (events, signal) => {
        if (!connection) return acceptDemoTest(events, project.id, signal);
        try {
          return (await api<{ results: Acknowledgement[] }>(path, connection, { events }, signal)).results;
        } catch (error) {
          if (!signal.aborted) setFeedback({ text: (error as Error).message, error: true });
          throw error;
        }
      },
      onDiagnostic(result) {
        if ((result.status === "accepted" || result.status === "duplicate") && result.event) {
          setReceipt(result.event.event_id);
          setFeedback({ text: "Test event accepted. Open the event debugger to inspect this receipt." });
        }
        if (result.status === "rejected" || result.status === "retry" || result.status === "dropped") {
          setFeedback((previous) => previous ?? { text: result.reason ?? "The collector could not accept this event.", error: true });
        }
      },
    });
    try {
      client.setConsent("granted");
      client.track("app_opened", {});
      await client.flush();
    } finally {
      client.dispose();
      setSending(false);
    }
  }

  return <>
    <Heading title={project.demo ? "SDK quickstart" : "Tracking setup"} description={project.demo ?
      "Instrument a first-party web app with explicit consent and typed events." : `Connect events to ${project.name} and verify collection.`}>
      {project.demo ? <Link className="button primary" href="/sample-store/">Open sample store <ArrowRight size={15} /></Link> :
        <Link className="button quiet" href={reportLink(project.id, "overview")}>Open analytics <ArrowRight size={15} /></Link>}
    </Heading>
    <nav className="surface setup-steps" aria-label="Tracking setup steps">
      <a href="#project-configuration"><Braces size={19} /><span><strong>Configure your project</strong><small>{connection ? "Collector connected" : "Browser simulation"}</small></span></a>
      <a href="#install-sdk"><Code2 size={19} /><span><strong>Install the SDK</strong><small>{copied ? "Code copied" : "Consent and event snippet"}</small></span></a>
      <a href="#verify-collection">{receipt ? <BadgeCheck size={19} /> : <Radio size={19} />}<span><strong>Verify collection</strong><small>{receipt ? "Test event accepted" : "Send a test event"}</small></span></a>
    </nav>
    <section id="project-configuration" className="surface">
      <div className="section-bar"><div><h2>Project configuration</h2><p>Use this identifier when initializing the SDK.</p></div><Braces size={20} className="muted" /></div>
      <div className="setup-config"><div><span className="muted">Project ID</span><code>{project.id}</code></div>
        <div><span className="muted">Collection mode</span><strong>{connection ? "Connected collector" : "Browser simulation"}</strong></div>
        {connection && <div><span className="muted">Collector endpoint</span><code>{connection.endpoint}/v1/collect</code></div>}</div>
      {!project.demo && <OriginSettings key={project.allowed_origins.join("|")} project={project} connection={connection} changed={onChange} />}
    </section>
    <section id="install-sdk" className="surface"><div className="section-bar"><div><h2>Install and initialize</h2><p>Use the <code>@pathstory/web</code> workspace package.</p></div><Code2 size={20} className="muted" /></div>
      <div className="editor-body sdk-quickstart">
        <p>Build the SDK with <code>pnpm sdk:build</code>. {connection ? "Install it in your web app and use the collector origin above." : "Connect a PathStory collector to get the endpoint for production events."}</p>
        <div className="code-toolbar"><span>TypeScript</span><button className="button quiet" onClick={() => void copy()}>{copied ? <Check size={15} /> : <Clipboard size={15} />}{copied ? "Copied" : "Copy code"}</button></div>
        <pre className="snippet"><code>{snippet}</code></pre>
        <details className="setup-tracking-plan"><summary>View accepted events and properties</summary>
          <TrackingPlanTable />
        </details>
      </div>
    </section>
    <section id="verify-collection" className="surface"><div className="section-bar"><div><h2>Verify collection</h2><p>Send a single <code>app_opened</code> event to this project.</p></div></div>
      <div className="editor-body verify-collection">
        <p>The setup test creates a receipt that expires after 24 hours. It is excluded from analytics.</p>
        {!canVerify ? <Notice>An analyst or admin can send a test event.</Notice> : !canSend &&
          <Notice>Add this dashboard origin to the project allowlist to send a test event from here.</Notice>}
        <div className="button-row"><button type="button" className="button primary" disabled={sending || !canVerify || !canSend} onClick={() => void send()}><Play size={15} /> {sending ? "Sending…" : "Send test event"}</button>
          <Link className="button quiet" href={reportLink(project.id, "events", receipt ? new URLSearchParams({ testReceipt: receipt }) : undefined)}>Open event debugger</Link></div>
        {feedback && <Notice type={feedback.error ? "error" : "success"}>{feedback.text}</Notice>}
      </div>
    </section>
  </>;
}

function OriginSettings({ project, connection, changed }: { project: AnalyticsProject; connection: Connection | null; changed: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (project.id === "independent-store" || (connection && connection.role !== "admin")) return null;
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const values = new FormData(event.currentTarget);
      const origins = parseOrigins(String(values.get("origins") ?? ""));
      if (connection) await api(`/projects/${project.id}/origins`, connection, { allowed_origins: origins });
      else await updateLocalOrigins(project.id, origins);
      changed();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return <form className="origin-form" onSubmit={(event) => void save(event)}>
    <label>Allowed origins<textarea name="origins" maxLength={2048} rows={2} defaultValue={project.allowed_origins.join("\n")} placeholder="https://app.example.com" /></label>
    <button className="button quiet" disabled={busy} type="submit">{busy ? "Saving…" : "Save origins"}</button>
    {error && <Notice type="error">{error}</Notice>}
  </form>;
}
