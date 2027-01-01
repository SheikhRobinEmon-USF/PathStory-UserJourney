"use client";

import { Download, Timer } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import {
  dayMs, demoWindow, eventLabels, eventNames, formatDuration, formatRate, maxReleaseDays, releaseComparison, releasePattern,
  releaseProblem, releaseText, type EventName, type ReleaseQuery, type ReleaseReport, type ReleaseWindow,
} from "../../../packages/analytics";
import { windowLabel } from "./activation-timing";
import { useReport } from "./api";
import { demoProject, reportLink } from "./navigation";
import { type ReportProps } from "./reports";
import { download, Empty, Heading, Notice, number, Pending, rangeLabel } from "./ui";

const dayChoices = [1, 3, 7, 14, 28];
const hourChoices = [1, 6, 24, 72, 168];
const selectable: EventName[] = eventNames.filter((name) => name !== "page_viewed");
const lower = (name: EventName) => eventLabels[name].toLowerCase();
const minuteInput = (iso: string) => iso.slice(0, 16);

function initialRelease(params: URLSearchParams, project: string): ReleaseQuery {
  const demo = project === demoProject.id;
  const pick = (key: string, fallback: EventName) => {
    const value = params.get(key) as EventName;
    return selectable.includes(value) ? value : fallback;
  };
  const today = Math.floor(Date.now() / dayMs) * dayMs;
  const deployed = params.get("deployed");
  const days = Number(params.get("days"));
  const hours = Number(params.get("hours"));
  const release = params.get("release") ?? "";
  const query: ReleaseQuery = {
    release: releasePattern.test(release) ? release : demo ? "checkout-2" : "release-1",
    deployed_at: deployed && Number.isFinite(Date.parse(deployed)) ? new Date(Date.parse(deployed)).toISOString()
      : demo ? "2026-11-08T00:00:00.000Z" : new Date(today - 7 * dayMs).toISOString(),
    days: Number.isInteger(days) && days >= 1 && days <= maxReleaseDays ? days : 7,
    start_event: pick("from", demo ? "product_viewed" : "app_opened"),
    activation_event: pick("to", demo ? "purchase_completed" : "signup_completed"),
    hours: Number.isInteger(hours) && hours >= 1 ? hours : 24,
  };
  return releaseProblem(query) ? { ...query, hours: Math.min(query.hours, query.days * 24 - 1) } : query;
}

export function ReleaseMonitoring(props: ReportProps) {
  const params = useSearchParams();
  return <ReleaseBuilder key={params.toString()} {...props} initial={initialRelease(params, props.project)} />;
}

function ReleaseBuilder({ initial, ...props }: ReportProps & { initial: ReleaseQuery }) {
  const [query, setQuery] = useState(initial);
  const problem = releaseProblem(query);
  const change = (next: Partial<ReleaseQuery>) => setQuery({ ...query, ...next });
  return <>
    <Heading title="Release monitoring" description="Compare activation in equal windows before and after a deployment." />
    <section className="surface editor" aria-labelledby="release-definition">
      <div className="section-bar"><div><h2 id="release-definition">Release and metric</h2>
        <p>The deployment time splits two windows of the same length. Times are UTC.</p></div></div>
      <div className="editor-body field-grid release-fields">
        <label>Release<input value={query.release} maxLength={64} spellCheck={false} onChange={(event) => change({ release: event.target.value })} /></label>
        <label>Deployed at (UTC)<input type="datetime-local" step={60} value={minuteInput(query.deployed_at)}
          onChange={(event) => event.target.value && change({ deployed_at: `${event.target.value}:00.000Z` })} /></label>
        <label>Window on each side<select value={query.days} onChange={(event) => change({ days: Number(event.target.value) })}>
          {[...new Set([...dayChoices, query.days])].sort((a, b) => a - b).map((days) => <option key={days} value={days}>{windowLabel(days * 24)}</option>)}</select></label>
        <label>Start event<select value={query.start_event} onChange={(event) => change({ start_event: event.target.value as EventName })}>
          {selectable.map((name) => <option key={name} value={name}>{eventLabels[name]}</option>)}</select></label>
        <label>Activation event<select value={query.activation_event} onChange={(event) => change({ activation_event: event.target.value as EventName })}>
          {selectable.map((name) => <option key={name} value={name}>{eventLabels[name]}</option>)}</select></label>
        <label>Completion window<select value={query.hours} onChange={(event) => change({ hours: Number(event.target.value) })}>
          {[...new Set([...hourChoices, query.hours])].sort((a, b) => a - b).map((hours) => <option key={hours} value={hours}>{windowLabel(hours)}</option>)}</select></label>
      </div>
    </section>
    {problem ? <section className="surface"><Notice type="error">{problem}</Notice></section> : <ReleaseResults {...props} query={query} />}
  </>;
}

function ReleaseResults({ events, connection, project, refresh, query }: ReportProps & { query: ReleaseQuery }) {
  // Browser projects hold simulated events up to the moment the page opened; the demo ends with its fixture.
  const [opened] = useState(() => Date.now());
  const cutoff = project === demoProject.id ? Date.parse(demoWindow.end) : opened;
  const local = useMemo(() => releaseComparison(events, query, cutoff, undefined, project), [events, query, cutoff, project]);
  const report = useReport<ReleaseReport>(connection, `/projects/${project}/releases/compare`, local, query, refresh);
  const data = report.data;
  return <>
    <section className="surface" aria-labelledby="release-results">
      <div className="section-bar"><div><h2 id="release-results">Before and after {query.release}</h2>
        <p>{lower(query.start_event)} to {lower(query.activation_event)} within {windowLabel(query.hours)}, {windowLabel(query.days * 24)} on each side</p></div></div>
      <Pending report={report} />
      {data && <>
        <p className="activation-reading">{releaseText(data)}</p>
        {data.status === "collecting" && <div className="editor-body"><Notice>The post-release window ends {data.post?.end ?? new Date(Date.parse(query.deployed_at) + query.days * dayMs).toISOString()}. Results appear once it has ended.</Notice></div>}
        {data.status === "insufficient" && <div className="editor-body"><Notice>Each window needs at least five eligible visitors. Choose a longer window or a shorter completion window.</Notice></div>}
        {data.pre ? <Windows report={data} /> : <Empty>The pre-release window has not ended yet.</Empty>}
        <div className="panel-foot">The difference is descriptive. Other changes in the same period can move the metric, so it does not show that the release caused the change.</div>
      </>}
    </section>
    {data && data.status === "compared" && <Source report={data} project={project} />}
  </>;
}

function Windows({ report }: { report: ReleaseReport }) {
  const rows: [string, ReleaseWindow | null][] = [["Before", report.pre], ["After", report.post]];
  const largest = Math.max(0.0001, ...rows.map(([, window]) => window?.activation_rate ?? 0));
  return <div className="table-scroll" tabIndex={0} role="region" aria-label="Activation before and after the release">
    <table className="duration-table"><caption className="sr-only">Activation in the windows before and after the release</caption>
      <thead><tr><th scope="col">Window</th><th scope="col">Dates</th><th scope="col" className="num">Eligible</th><th scope="col" className="num">Activated</th>
        <th scope="col" className="num">Rate</th><th scope="col" className="num">Median</th><th scope="col" className="num">Still in window</th>
        <th scope="col"><span className="sr-only">Relative rate</span></th></tr></thead>
      <tbody>{rows.map(([label, window]) => <tr key={label}>
        <th scope="row">{label}</th>
        {window ? <>
          <td>{rangeLabel(window)}</td>
          <td className="num">{window.suppressed ? "Hidden" : number(window.eligible)}</td>
          <td className="num">{window.suppressed ? "Hidden" : number(window.activated)}</td>
          <td className="num">{formatRate(window.activation_rate)}</td>
          <td className="num">{formatDuration(window.median_ms)}</td>
          <td className="num">{window.immature === null ? "—" : number(window.immature)}</td>
          <td className="duration-cell">{window.activation_rate ? <span aria-hidden="true" className="duration-bar" style={{ width: `${window.activation_rate / largest * 100}%` }} /> : null}</td>
        </> : <td colSpan={7}>Not ended</td>}
      </tr>)}</tbody>
      {report.difference !== null && <tfoot><tr><th scope="row">Change</th><td colSpan={3} /><td className="num">
        {`${report.difference > 0 ? "+" : report.difference < 0 ? "−" : ""}${Math.abs(report.difference * 100).toFixed(1)} pts`}</td><td colSpan={3} /></tr></tfoot>}
    </table>
  </div>;
}

function Source({ report, project }: { report: ReleaseReport; project: string }) {
  const { fact } = report;
  const after = new URLSearchParams({ start: report.post!.start, end: report.post!.end, from: fact.query.start_event, to: fact.query.activation_event, hours: String(fact.query.hours) });
  return <section className="surface" aria-labelledby="release-source">
    <div className="section-bar"><div><h2 id="release-source">Query details</h2><p>What this comparison was computed from.</p></div>
      <button className="button quiet" type="button" onClick={() => download(`pathstory-${fact.id}.json`, { fact, pre: report.pre, post: report.post, summary: releaseText(report) })}>
        <Download size={15} /> Export JSON</button></div>
    <div className="editor-body activation-source">
      <dl>
        <dt>Query version</dt><dd>{fact.query_version}</dd><dt>Fact ID</dt><dd>{fact.id}</dd>
        <dt>Source events</dt><dd>{number(fact.source_event_count)}</dd><dt>Latest event received</dt><dd>{fact.source_watermark ?? "Unavailable"}</dd>
      </dl>
      <details><summary>Definition and caveats</summary><ul>{fact.caveats.map((caveat) => <li key={caveat}>{caveat}</li>)}</ul></details>
      <Link className="text-link" href={reportLink(project, "activation", after)}><Timer size={17} /> Open the post-release window in activation timing</Link>
    </div>
  </section>;
}
