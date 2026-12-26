"use client";

import { CheckCircle2, Clock3, Download, FlaskConical, GitBranch, Hourglass, Timer, UsersRound } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import {
  activation, activationText, categories, categoryEvents, eventLabels, eventNames, formatDuration, formatRate, maxActivationHours,
  type ActivationQuery, type ActivationReport, type Category, type EventName,
} from "../../../packages/analytics";
import { useReport } from "./api";
import { demoProject, reportLink } from "./navigation";
import { DateRange, defaultWindow, type ReportProps } from "./reports";
import { download, Empty, Heading, Notice, number, Pending, rangeLabel } from "./ui";

const windowChoices = [1, 6, 24, 72, 168, 336, 720];
const categoryLabels: Record<Category, string> = { furniture: "Furniture", lighting: "Lighting", textiles: "Textiles" };
const pairs: [Category, Category][] = [["furniture", "lighting"], ["furniture", "textiles"], ["lighting", "textiles"]];
const selectable: EventName[] = eventNames.filter((name) => name !== "page_viewed");

export const windowLabel = (hours: number) => hours % 24 ? `${hours} ${hours === 1 ? "hour" : "hours"}` : `${hours / 24} ${hours === 24 ? "day" : "days"}`;
const lower = (name: EventName) => eventLabels[name].toLowerCase();

function initialActivation(params: URLSearchParams, project: string): ActivationQuery {
  const demo = project === demoProject.id;
  const pick = (key: string, fallback: EventName) => {
    const value = params.get(key) as EventName;
    return selectable.includes(value) ? value : fallback;
  };
  const start_event = pick("from", demo ? "product_viewed" : "app_opened");
  let activation_event = pick("to", demo ? "purchase_completed" : "signup_completed");
  if (activation_event === start_event) activation_event = selectable.find((name) => name !== start_event)!;
  const hours = Number(params.get("hours"));
  const compare = params.getAll("compare").filter((value): value is Category => categories.includes(value as Category));
  return {
    ...defaultWindow(params, project), start_event, activation_event,
    hours: Number.isInteger(hours) && hours >= 1 && hours <= maxActivationHours ? hours : demo ? 168 : 24,
    segments: compare.length === 2 && compare[0] !== compare[1] && categoryEvents.includes(start_event) ? compare : [],
  };
}

export function ActivationTiming(props: ReportProps) {
  const params = useSearchParams();
  return <ActivationBuilder key={params.toString()} {...props} initial={initialActivation(params, props.project)} />;
}

function ActivationBuilder({ initial, ...props }: ReportProps & { initial: ActivationQuery }) {
  const [query, setQuery] = useState(initial);
  const segmented = categoryEvents.includes(query.start_event);
  const valid = query.start_event !== query.activation_event;
  function change(next: Partial<ActivationQuery>) {
    const merged = { ...query, ...next };
    setQuery({ ...merged, segments: categoryEvents.includes(merged.start_event) ? merged.segments : [] });
  }
  return <>
    <Heading title="Activation timing" description="Measure how many visitors reach a meaningful first-value event and how long it takes them.">
      <DateRange window={query} project={props.project} update={(window) => change(window)} />
    </Heading>
    <section className="surface editor" aria-labelledby="activation-definition">
      <div className="section-bar"><div><h2 id="activation-definition">Activation definition</h2>
        <p>Each anonymous visitor enters once, on the first known start event in this date range.</p></div></div>
      <div className="editor-body field-grid activation-fields">
        <label>Start event<select value={query.start_event} onChange={(event) => change({ start_event: event.target.value as EventName })}>
          {selectable.map((name) => <option key={name} value={name}>{eventLabels[name]}</option>)}</select></label>
        <label>Activation event<select value={query.activation_event} onChange={(event) => change({ activation_event: event.target.value as EventName })}>
          {selectable.map((name) => <option key={name} value={name}>{eventLabels[name]}</option>)}</select></label>
        <label>Completion window<select value={query.hours} onChange={(event) => change({ hours: Number(event.target.value) })}>
          {[...new Set([...windowChoices, query.hours])].sort((a, b) => a - b).map((hours) => <option key={hours} value={hours}>{windowLabel(hours)}</option>)}</select></label>
        <label>Compare entry categories<select disabled={!segmented} aria-describedby="compare-help" value={query.segments.join(",")}
          onChange={(event) => change({ segments: event.target.value ? event.target.value.split(",") as Category[] : [] })}>
          <option value="">No comparison</option>
          {pairs.map((pair) => <option key={pair.join()} value={pair.join(",")}>{categoryLabels[pair[0]]} vs {categoryLabels[pair[1]]}</option>)}
        </select></label>
      </div>
      <p className="muted editor-note" id="compare-help">{segmented ? "Segments use the category of each visitor’s entry event." : "Category comparison requires a product or cart start event."}</p>
    </section>
    {valid ? <ActivationResults {...props} query={query} /> :
      <section className="surface"><Notice type="error">Choose different start and activation events.</Notice></section>}
  </>;
}

function ActivationResults({ events, connection, project, refresh, query }: ReportProps & { query: ActivationQuery }) {
  const report = useReport<ActivationReport>(connection, `/projects/${project}/activation/query`,
    useMemo(() => activation(events, query, undefined, project), [events, query, project]), query, refresh);
  const data = report.data;
  const window = windowLabel(query.hours);
  return <>
    <section className="surface" aria-labelledby="activation-results">
      <div className="section-bar"><div><h2 id="activation-results">Time to first value</h2>
        <p>{rangeLabel(query)} · UTC · {lower(query.start_event)} to {lower(query.activation_event)} within {window}</p></div><Timer size={20} className="muted" /></div>
      <Pending report={report} />
      {data && (data.suppressed ? <Empty>Fewer than five visitors have a complete {window} follow-up window in this date range. Choose a longer date range or a shorter completion window.</Empty> : <>
        <p className="activation-reading">{activationText(data.fact)}</p>
        <div className="metric-grid activation-metrics">
          <Metric icon={<UsersRound size={18} />} label="Eligible visitors" value={number(data.overall.eligible)} detail={`Complete ${window} follow-up`} />
          <Metric icon={<CheckCircle2 size={18} />} label="Activated" value={formatRate(data.overall.activation_rate)} detail={`${number(data.overall.activated)} visitors within ${window}`} />
          <Metric icon={<Clock3 size={18} />} label="Median time" value={formatDuration(data.overall.median_ms)} detail="50th percentile among activated" />
          <Metric icon={<Timer size={18} />} label="90th percentile" value={formatDuration(data.overall.p90_ms)} detail="Nearest-rank among activated" />
          <Metric icon={<Hourglass size={18} />} label="Not activated" value={number(data.overall.not_activated)} detail="Mature entries without activation" />
          <Metric icon={<Clock3 size={18} />} label="Excluded as immature" value={number(data.immature)} detail={data.immature === null ? "Withheld when small" : "Follow-up still open at cutoff"} />
        </div>
        {data.overall.histogram ? <Histogram bins={data.overall.histogram} activated={data.overall.activated!} /> :
          <Notice>Timing is withheld until at least five visitors activate.</Notice>}
      </>)}
    </section>
    {data && !data.suppressed && query.segments.length === 2 && <Comparison report={data} />}
    {data && !data.suppressed && <Bottleneck report={data} query={query} project={project} />}
  </>;
}

function Metric({ icon, label, value, detail }: { icon: ReactNode; label: string; value: string; detail: string }) {
  return <article className="surface metric"><div className="metric-title"><h3>{label}</h3><span>{icon}</span></div>
    <div className="metric-value">{value}</div><p>{detail}</p></article>;
}

function Histogram({ bins, activated }: { bins: NonNullable<ActivationReport["overall"]["histogram"]>; activated: number }) {
  const largest = Math.max(1, ...bins.map((bin) => bin.count));
  return <div className="table-scroll" tabIndex={0} role="region" aria-label="Time to activation distribution">
    <table className="duration-table"><caption>Elapsed time from entry to activation among {number(activated)} activated visitors</caption>
      <thead><tr><th scope="col">Elapsed time</th><th scope="col">Visitors</th><th scope="col">Share</th><th scope="col"><span className="sr-only">Relative count</span></th></tr></thead>
      <tbody>{bins.map((bin, index) => <tr key={bin.upper_ms}>
        <th scope="row">{index === 0 ? `Up to ${formatDuration(bin.upper_ms)}` : `${formatDuration(bins[index - 1].upper_ms)} to ${formatDuration(bin.upper_ms)}`}</th>
        <td className="mono">{number(bin.count)}</td><td>{formatRate(bin.count / activated)}</td>
        <td className="duration-cell"><span aria-hidden="true" className="duration-bar" style={{ width: `${bin.count / largest * 100}%` }} /></td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function Comparison({ report }: { report: ActivationReport }) {
  return <section className="surface" aria-labelledby="activation-comparison">
    <div className="section-bar"><div><h2 id="activation-comparison">Entry category comparison</h2><p>Aggregate segments by the category of each visitor’s entry event.</p></div></div>
    {report.comparison ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Activation by entry category">
      <table><caption className="sr-only">Activation rate and timing by entry category</caption>
        <thead><tr><th scope="col">Entry category</th><th scope="col">Eligible</th><th scope="col">Activated</th><th scope="col">Rate</th><th scope="col">Median</th><th scope="col">90th percentile</th></tr></thead>
        <tbody>{report.comparison.map((row) => <tr key={row.segment}><th scope="row">{categoryLabels[row.segment]}</th>
          <td>{number(row.eligible)}</td><td>{number(row.activated)}</td><td>{formatRate(row.activation_rate)}</td>
          <td>{formatDuration(row.median_ms)}</td><td>{formatDuration(row.p90_ms)}</td></tr>)}</tbody>
      </table>
    </div> : <div className="editor-body"><Notice>Comparison withheld. Each segment, and the entries outside the pair, needs at least five eligible visitors so no small group can be derived.</Notice></div>}
    <div className="panel-foot">Timing in a segment is withheld below five activated visitors. Differences between segments are descriptive.</div>
  </section>;
}

function Bottleneck({ report, query, project }: { report: ActivationReport; query: ActivationQuery; project: string }) {
  const { fact, overall } = report;
  const window = windowLabel(query.hours);
  const funnel = new URLSearchParams({ start: query.start, end: query.end, entity: "visitor", segment: "all", minutes: String(Math.min(query.hours * 60, 1440)) });
  funnel.append("step", query.start_event);
  funnel.append("step", query.activation_event);
  function exportReport() {
    download(`pathstory-${fact.id}.json`, {
      fact, histogram: overall.histogram, immature: report.immature,
      comparison: report.comparison, comparison_status: report.comparison_status, observation: activationText(fact),
    });
  }
  return <section className="surface" aria-labelledby="activation-bottleneck">
    <div className="section-bar"><div><h2 id="activation-bottleneck">Activation bottleneck</h2><p>Conversion and elapsed time from the same verified cohort.</p></div><FlaskConical size={20} className="muted" /></div>
    <div className="story-grid">
      <article className="story-observation">
        <h3>Observation</h3>
        <p><strong>{number(overall.not_activated)} of {number(overall.eligible)} eligible visitors</strong> did not reach {lower(query.activation_event)} within {window} of their first {lower(query.start_event)}.
          {overall.median_ms !== null && <> Half of activated visitors took {formatDuration(overall.median_ms)} or less, and 90% took {formatDuration(overall.p90_ms)} or less.</>}</p>
        <h4>Hypothesis to test, not a finding</h4>
        <p>If visitors who have not activated within {overall.median_ms !== null ? formatDuration(overall.median_ms) : "the median time"} receive a clearer route to {lower(query.activation_event)}, more of them may activate within {window}. Confirm with a controlled experiment and check its assignment balance in Experiment traffic before acting.</p>
        <h4>Alternative explanation</h4>
        <p>Visitors may complete the activation outside this browser or after the window, or the activation event may be missing from instrumentation. Elapsed time alone cannot establish cause.</p>
        <Link className="text-link" href={reportLink(project, "funnels", funnel)}><GitBranch size={17} /> Open as a visitor funnel{query.hours > 24 && " (funnels allow up to 24 hours)"}</Link>
      </article>
      <aside className="story-provenance"><h3>Fact ledger</h3><dl>
        <dt>Query version</dt><dd>{fact.query_version}</dd><dt>Fact ID</dt><dd>{fact.id}</dd>
        <dt>Percentiles</dt><dd>Nearest rank</dd><dt>Source events</dt><dd>{number(fact.source_event_count)}</dd>
        <dt>Last receipt in window</dt><dd>{fact.source_watermark ?? "Unavailable"}</dd></dl>
        <div className="button-row"><button className="button quiet" type="button" onClick={exportReport}><Download size={15} /> Export JSON</button></div>
        <details><summary>Metric definition and caveats</summary><ul>{fact.caveats.map((caveat) => <li key={caveat}>{caveat}</li>)}</ul></details>
      </aside>
    </div>
  </section>;
}
