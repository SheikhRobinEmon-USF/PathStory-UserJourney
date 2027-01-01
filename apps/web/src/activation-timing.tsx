"use client";

import { Download, GitBranch } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import {
  activation, activationText, categories, categoryEvents, eventLabels, eventNames, formatDuration, formatRate, maxActivationHours,
  type ActivationQuery, type ActivationReport, type Category, type EventName,
} from "../../../packages/analytics";
import { useReport } from "./api";
import { demoProject, reportLink } from "./navigation";
import { DateRange, defaultWindow, type ReportProps } from "./reports";
import { download, Empty, Heading, Metric, Notice, number, Pending, rangeLabel } from "./ui";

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
    <Heading title="Activation timing" description="How many visitors reach an activation event, and how long it takes them.">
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
      <div className="section-bar"><div><h2 id="activation-results">Results</h2>
        <p>{rangeLabel(query)} · UTC · {lower(query.start_event)} to {lower(query.activation_event)} within {window}</p></div></div>
      <Pending report={report} />
      {data && (data.suppressed ? <Empty>Fewer than five visitors in this date range have a full {window} to activate. Choose a longer date range or a shorter completion window.</Empty> : <>
        <p className="activation-reading">{activationText(data.fact)}</p>
        <div className="metric-grid activation-metrics">
          <Metric label="Eligible visitors" value={number(data.overall.eligible)} detail={`With a full ${window} to activate`} />
          <Metric label="Activated" value={formatRate(data.overall.activation_rate)} detail={`${number(data.overall.activated)} visitors within ${window}`} />
          <Metric label="Median time" value={formatDuration(data.overall.median_ms)} detail="Among activated visitors" />
          <Metric label="90th percentile" value={formatDuration(data.overall.p90_ms)} detail="Among activated visitors" />
          <Metric label="Not activated" value={number(data.overall.not_activated)} detail={`Full ${window} elapsed`} />
          <Metric label="Still in window" value={number(data.immature)} detail={data.immature === null ? "Withheld when small" : "Excluded until the window closes"} />
        </div>
        {data.overall.histogram ? <Histogram bins={data.overall.histogram} activated={data.overall.activated!} /> :
          <Notice>Timing is withheld until at least five visitors activate.</Notice>}
      </>)}
    </section>
    {data && !data.suppressed && query.segments.length === 2 && <Comparison report={data} />}
    {data && !data.suppressed && <Source report={data} query={query} project={project} />}
  </>;
}

function Histogram({ bins, activated }: { bins: NonNullable<ActivationReport["overall"]["histogram"]>; activated: number }) {
  const largest = Math.max(1, ...bins.map((bin) => bin.count));
  return <div className="table-scroll" tabIndex={0} role="region" aria-label="Time to activation distribution">
    <table className="duration-table"><caption>Elapsed time from entry to activation among {number(activated)} activated visitors</caption>
      <thead><tr><th scope="col">Elapsed time</th><th scope="col" className="num">Visitors</th><th scope="col" className="num">Share</th><th scope="col"><span className="sr-only">Relative count</span></th></tr></thead>
      <tbody>{bins.map((bin, index) => <tr key={bin.upper_ms}>
        <th scope="row">{index === 0 ? `Up to ${formatDuration(bin.upper_ms)}` : `${formatDuration(bins[index - 1].upper_ms)} to ${formatDuration(bin.upper_ms)}`}</th>
        <td className="num">{number(bin.count)}</td><td className="num">{formatRate(bin.count / activated)}</td>
        <td className="duration-cell">{bin.count > 0 && <span aria-hidden="true" className="duration-bar" style={{ width: `${bin.count / largest * 100}%` }} />}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function Comparison({ report }: { report: ActivationReport }) {
  return <section className="surface" aria-labelledby="activation-comparison">
    <div className="section-bar"><div><h2 id="activation-comparison">Entry category comparison</h2><p>Grouped by the product category of each visitor’s first start event.</p></div></div>
    {report.comparison ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Activation by entry category">
      <table><caption className="sr-only">Activation rate and timing by entry category</caption>
        <thead><tr><th scope="col">Entry category</th><th scope="col">Eligible</th><th scope="col">Activated</th><th scope="col">Rate</th><th scope="col">Median</th><th scope="col">90th percentile</th></tr></thead>
        <tbody>{report.comparison.map((row) => <tr key={row.segment}><th scope="row">{categoryLabels[row.segment]}</th>
          <td>{number(row.eligible)}</td><td>{number(row.activated)}</td><td>{formatRate(row.activation_rate)}</td>
          <td>{formatDuration(row.median_ms)}</td><td>{formatDuration(row.p90_ms)}</td></tr>)}</tbody>
      </table>
    </div> : <div className="editor-body"><Notice>Comparison hidden. Both categories, and the visitors outside them, need at least five eligible visitors; otherwise a small group could be worked out by subtraction.</Notice></div>}
    <div className="panel-foot">Timing is hidden for a category with fewer than five activated visitors. A difference between categories is not evidence of a cause.</div>
  </section>;
}

function Source({ report, query, project }: { report: ActivationReport; query: ActivationQuery; project: string }) {
  const { fact, overall } = report;
  const funnel = new URLSearchParams({ start: query.start, end: query.end, entity: "visitor", segment: "all", minutes: String(Math.min(query.hours * 60, 1440)) });
  funnel.append("step", query.start_event);
  funnel.append("step", query.activation_event);
  function exportReport() {
    download(`pathstory-${fact.id}.json`, {
      fact, histogram: overall.histogram, immature: report.immature,
      comparison: report.comparison, comparison_status: report.comparison_status, summary: activationText(fact),
    });
  }
  return <section className="surface" aria-labelledby="activation-source">
    <div className="section-bar"><div><h2 id="activation-source">Query details</h2><p>What this result was computed from.</p></div>
      <button className="button quiet" type="button" onClick={exportReport}><Download size={15} /> Export JSON</button></div>
    <div className="editor-body activation-source">
      <dl>
        <dt>Query version</dt><dd>{fact.query_version}</dd><dt>Fact ID</dt><dd>{fact.id}</dd>
        <dt>Percentiles</dt><dd>Nearest rank</dd><dt>Source events</dt><dd>{number(fact.source_event_count)}</dd>
        <dt>Latest event received</dt><dd>{fact.source_watermark ?? "Unavailable"}</dd>
      </dl>
      <details><summary>Definition and caveats</summary><ul>{fact.caveats.map((caveat) => <li key={caveat}>{caveat}</li>)}</ul></details>
      <Link className="text-link" href={reportLink(project, "funnels", funnel)}><GitBranch size={17} /> Open as a visitor funnel{query.hours > 24 && " (funnels allow up to 24 hours)"}</Link>
    </div>
  </section>;
}
