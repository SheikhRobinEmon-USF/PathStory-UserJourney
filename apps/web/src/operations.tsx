"use client";

import { ArrowRight, BadgeCheck, Braces, Check, ChevronRight, Clipboard, Code2, LockKeyhole, Radio, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { trackingPlan } from "@pathstory/contracts";
import { eventLabels, type ReceivedEvent, type Session } from "../../../packages/analytics";
import { api, apiUrl, useReport } from "./api";
import { deleteDemoSubject, localJourneys, profiles, resetDemo, useDemo } from "./demo";
import type { ReportProps } from "./reports";
import { date, Empty, Heading, icons, Notice, Pending } from "./ui";

type Stream = { events: ReceivedEvent[]; next_cursor: string | null; diagnostics: { id: string; status: string; reason?: string; received_at?: string }[] };

export function Events({ events, project, connection, refresh }: ReportProps) {
  const demo = useDemo();
  const [page, setPage] = useState(0);
  const [cursor, setCursor] = useState<string[]>([]);
  const [selected, setSelected] = useState<string>();
  const [tab, setTab] = useState<"events" | "diagnostics">("events");
  const sorted = [...events].sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at) || b.event_id.localeCompare(a.event_id));
  const report = useReport<Stream>(connection, `/projects/${project}/events?limit=20${cursor.length ? `&cursor=${encodeURIComponent(cursor.at(-1)!)}` : ""}`, {
    events: sorted.slice(page * 20, (page + 1) * 20), next_cursor: (page + 1) * 20 < sorted.length ? "next" : null,
    diagnostics: demo.diagnostics.map((item, index) => ({ ...item, id: String(index) })),
  }, undefined, refresh);
  const stream = report.data;
  const item = stream?.events.find((event) => event.event_id === selected) ?? stream?.events[0];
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
      <div className="section-bar"><div><h2>Collector stream</h2><p>Most recent server receipts first.</p></div><Link className="button quiet" href="/sample-store/"><Radio size={16} /> Send a sample event</Link></div>
      <div className="switcher" aria-label="Collector stream view"><button aria-pressed={tab === "events"} onClick={() => setTab("events")}>Accepted events</button>
        <button aria-pressed={tab === "diagnostics"} onClick={() => { setTab("diagnostics"); setCursor([]); }}>Diagnostics</button></div>
      <Pending report={report} />
      {stream && (tab === "events" ? item ? <div className="inspector-grid">
        <div><div className="table-scroll"><table><caption className="sr-only">Accepted events by receipt time</caption><thead><tr><th scope="col">Event</th><th scope="col">Received in UTC</th><th scope="col">Source</th></tr></thead><tbody>
          {stream.events.map((event) => { const Icon = icons[event.event_name]; return <tr key={event.event_id} className={item.event_id === event.event_id ? "active-row" : ""}><td>
            <button className="table-select" aria-pressed={item.event_id === event.event_id} onClick={() => setSelected(event.event_id)}><Icon size={16} />{eventLabels[event.event_name]}</button>
          </td><td>{date(event.received_at, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle:"h23" })}</td><td><span className="source-tag">{event.source}</span></td></tr>; })}
        </tbody></table></div>
        <div className="pagination"><button className="button quiet" onClick={() => navigate(-1)} disabled={!previous}>Previous</button>
          <span>Page {connection ? cursor.length + 1 : page + 1}</span><button className="button quiet" onClick={() => navigate(1)} disabled={!stream.next_cursor}>Next</button></div></div>
        <EventDetail event={item} />
      </div> : <Empty>No accepted events are available on this page.</Empty> :
        stream.diagnostics.length ? <div className="table-scroll"><table><caption>Bounded diagnostics with payloads omitted</caption><thead><tr><th scope="col">Status</th><th scope="col">Reason</th><th scope="col">Receipt</th></tr></thead>
          <tbody>{stream.diagnostics.map((diagnostic) => <tr key={diagnostic.id}><td>{diagnostic.status}</td><td className="mono">{diagnostic.reason}</td><td>{diagnostic.received_at ?? "Local simulator"}</td></tr>)}</tbody></table></div> :
          <Empty>No rejections or duplicates recorded.</Empty>)}
    </section>
  </>;
}

function EventDetail({ event }: { event: ReceivedEvent }) {
  const { source, received_at, skew_seconds, ...payload } = event;
  const fields = Object.keys(trackingPlan.events[event.event_name].properties).join(", ") || "No properties";
  return <aside className="event-detail"><div className="eyebrow"><BadgeCheck size={16} /> Accepted</div><h3>{event.event_name}</h3>
    <dl><dt>Tracking plan</dt><dd>{event.schema_version}</dd><dt>Occurred (UTC)</dt><dd>{event.occurred_at}</dd><dt>Received (UTC)</dt><dd>{received_at}</dd><dt>Receipt delay / skew</dt><dd>{skew_seconds ?? 0}s</dd>
    <dt>Source</dt><dd>{source === "browser" ? "Browser · self-reported consent" : "Fictional demo"}</dd><dt>Allowed properties</dt><dd>{fields}</dd></dl>
    <h4>Accepted envelope</h4><pre><code>{JSON.stringify(payload, null, 2)}</code></pre>
  </aside>;
}

export function People({ connection, project, refresh }: ReportProps) {
  const demo = useDemo();
  const list = useReport(connection, `/projects/${project}/people`, profiles.filter((profile) => !demo.removed.includes(profile.id)), undefined, refresh);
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
  const plan = useReport(connection, `/projects/${project}/tracking-plan`, { plan: trackingPlan, origins: [], retention_days: 30, minimum_cohort: 5 }, undefined, refresh);
  const options = profiles.filter((item) => !demo.removed.includes(item.id));
  const canWrite = !connection || connection.role === "admin";
  async function erase() {
    if (!/^(?:anon|person)-[a-z0-9-]{1,60}$/.test(subject.trim())) return;
    if (!window.confirm(`Delete all eligible records for ${subject.trim()}?`)) return;
    setBusy(true);
    try {
      const count = connection ? (await api<{ deleted_events: number }>(`/projects/${project}/privacy/delete`, connection.access_token, { subject: subject.trim() })).deleted_events : deleteDemoSubject(subject.trim());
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
      if (connection) await api(`/projects/${project}/demo/reset`, connection.access_token, {});
      else resetDemo();
      feedback({ text: "The original demo dataset was restored." });
      setSubject("");
      changed();
    } catch (error) { feedback({ text: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  }
  return <>
    <Heading title="Privacy & settings" description="Review consent controls, allowed event properties, and data removal." />
    <section className="surface"><div className="section-bar"><div><h2>Data controls</h2><p>Project identifier <code>{project}</code></p></div><ShieldCheck size={20} className="muted" /></div><Pending report={plan} />
      {plan.data && <div className="governance-grid"><div><h3>Consent</h3><p>Analytics begin after an explicit opt-in. The sample store stops tracking and clears its queued events on withdrawal.</p><Link className="text-link" href="/sample-store/">Open sample consent controls <ArrowRight size={14} /></Link></div>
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
      <div className="table-scroll"><table><caption className="sr-only">Allowed event names and properties</caption><thead><tr><th scope="col">Event name</th><th scope="col">Allowed keys</th></tr></thead><tbody>
        {Object.entries(trackingPlan.events).map(([name, rule]) => <tr key={name}><td><code>{name}</code></td><td>{Object.keys(rule.properties).join(", ") || "None"}</td></tr>)}
      </tbody></table></div>
    </section>
  </>;
}

const snippet = `import { createPathStory } from "@pathstory/web";

const analytics = createPathStory({
  projectId: "demo-store",
  endpoint: "http://localhost:8000/v1/collect",
  consent: "denied",
  allowedEvents: ["product_viewed", "add_to_cart",
    "checkout_started", "purchase_completed"]
});

// Called by the host after explicit consent.
analytics.setConsent("granted");
analytics.track("product_viewed", {
  product_id: "p-12", category: "furniture"
});
await analytics.flush();`;

export function SDK() {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(snippet); setCopied(true); }
    catch { setCopied(false); }
  }
  return <>
    <Heading title="SDK quickstart" description="Instrument a first-party web app with explicit consent and typed events.">
      <Link className="button primary" href="/sample-store/">Open sample store <ArrowRight size={15} /></Link></Heading>
    <section className="surface"><div className="section-bar"><div><h2>Install and initialize</h2><p>Use the local <code>@pathstory/web</code> workspace package.</p></div><Code2 size={20} className="muted" /></div>
      <div className="editor-body sdk-quickstart"><p>Build the SDK with <code>pnpm sdk:build</code>. Configure the public project identifier and allow your app’s origin on the collector before sending events.</p>
        <div className="code-toolbar"><span>TypeScript</span><button className="button quiet" onClick={() => void copy()}>{copied ? <Check size={15} /> : <Clipboard size={15} />}{copied ? "Copied" : "Copy code"}</button></div>
        <pre className="snippet"><code>{snippet}</code></pre>
      </div>
    </section>
    <section className="surface"><div className="section-bar"><div><h2>Verify the integration</h2><p>Work from the sample store to the collector stream.</p></div></div>
      <ol className="quickstart-steps"><li>Perform a storefront action with analytics off and check that no event was sent.</li><li>Enable analytics, view a product, and add it to the cart. Open the debugger and inspect the accepted envelope.</li><li>Withdraw analytics consent to clear the queue. Use Privacy & settings to delete activity already received.</li></ol>
      <div className="panel-foot">{apiUrl ? "Sign in to the local collector to verify delivery to PostgreSQL." : "This static demo uses an in-browser collector and fictional test actions."}</div>
    </section>
  </>;
}
