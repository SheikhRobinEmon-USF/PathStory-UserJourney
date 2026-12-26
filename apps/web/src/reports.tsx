"use client";

import { BookOpen, CalendarDays, ChartNoAxesColumnIncreasing, CheckCircle2, Clock3, Download, FileText, GitBranch, Layers3, ListFilter, Plus, Route, Share2, UsersRound, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import {
  activationSteps, dayMs, defaultSteps, demoWindow, eventLabels, eventNames, formatRate, funnel, overview, paths, retention, storyText,
  type Entity, type EventName, type FunnelQuery, type PathQuery, type ReceivedEvent, type RetentionQuery,
  type Segment, type Window, type Story,
} from "../../../packages/analytics";
import { api, useReport, type Connection } from "./api";
import { ActivityChart } from "./activity-chart";
import { pinDemo } from "./demo";
import { RevenueOpportunity } from "./revenue-opportunity";
import { demoProject, reportLink, sdkLink, subscribeToLocation } from "./navigation";
import { date, Empty, Evidence, exportFact, Heading, icons, JourneyMap, largestLossStep, Notice, number, Pending, Progress, rangeLabel } from "./ui";
import { ShareReport, WorkspaceDialog } from "./workspace-dialog";

export type ReportProps = { project: string; events: ReceivedEvent[]; connection: Connection | null; refresh: number };
const defaultQuery: FunnelQuery = { ...demoWindow, steps: defaultSteps, minutes: 30, entity: "session", segment: "all" };
const descriptions = {
  overview: "See where sessions convert, where they drop off, and the events behind each step.",
  funnels: "Define a sequence and measure how many eligible journeys finish it.",
  paths: "Explore the event sequences before and after a selected moment.",
  retention: "Measure when anonymous visitors return after their first qualifying event.",
  stories: "Turn verified funnel counts into a report you can save and share.",
};

function recentWindow(days = 7): Window {
  const now = Date.now();
  return { start: new Date(now - days * 86400000).toISOString(), end: new Date(now).toISOString() };
}

export function defaultWindow(params: URLSearchParams, project = demoProject.id): Window {
  const start = params.get("start");
  const end = params.get("end");
  if (start && end && Number.isFinite(Date.parse(start)) && Number.isFinite(Date.parse(end)) &&
      Date.parse(start) < Date.parse(end) && Date.parse(end) - Date.parse(start) <= 93 * 86400000) {
    return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
  }
  return project === demoProject.id ? demoWindow : recentWindow();
}

function initialQuery(params: URLSearchParams, project = demoProject.id): FunnelQuery {
  const steps = params.getAll("step").filter((step): step is EventName => eventNames.includes(step as EventName));
  const requestedMinutes = Number(params.get("minutes"));
  const segment = params.get("segment");
  return {
    ...defaultQuery, ...defaultWindow(params, project),
    steps: steps.length >= 2 && steps.length <= 6 ? steps : project === demoProject.id ? defaultSteps : activationSteps,
    minutes: Number.isInteger(requestedMinutes) && requestedMinutes > 0 && requestedMinutes <= 1440 ? requestedMinutes : 30,
    entity: params.get("entity") === "visitor" ? "visitor" : "session",
    segment: (segment === "lighting" || segment === "furniture" || segment === "textiles") &&
      ["product_viewed", "add_to_cart"].includes(steps[0] ?? defaultSteps[0]) ? segment : "all",
  };
}

function queryParams(query: FunnelQuery) {
  const params = new URLSearchParams({ start: query.start, end: query.end, minutes: String(query.minutes), entity: query.entity, segment: query.segment });
  query.steps.forEach((step) => params.append("step", step));
  return params;
}

function storyParams(query: FunnelQuery, index: number) {
  const params = queryParams(query);
  params.set("focus", String(index));
  return params;
}

function activationParams(query: FunnelQuery) {
  const [from, to] = [query.steps[0], query.steps.at(-1)!];
  return new URLSearchParams({ start: query.start, end: query.end, from, to: from === to ? "" : to });
}

function pathParams(query: FunnelQuery, index: number) {
  return new URLSearchParams({ anchor: query.steps[Math.max(0, index - 1)], start: query.start, end: query.end });
}

const subscribeToHydration = () => () => {};

export function DateRange({ window, update, project = demoProject.id }: { window: Window; update: (window: Window) => void; project?: string }) {
  const ready = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const [choosing, setChoosing] = useState(false);
  const demo = project === demoProject.id;
  const days = (Date.parse(window.end) - Date.parse(window.start)) / dayMs;
  const rolling = window.end.slice(11) !== "00:00:00.000Z";
  const current = demo && window.start === demoWindow.start && window.end === demoWindow.end ? "demo" :
    demo && window.start === "2026-11-08T00:00:00.000Z" && window.end === demoWindow.end ? "second" :
    days === 7 && rolling ? "latest" : days === 30 && rolling ? "month" : "custom";
  return <><label className="date-range"><CalendarDays size={16} /><span className="sr-only">Report date range</span>
    <select value={current} disabled={!ready} onChange={(event) => {
      const value = event.target.value;
      if (value === "demo") update(demoWindow);
      if (value === "second") update({ ...demoWindow, start: "2026-11-08T00:00:00.000Z" });
      if (value === "latest") update(recentWindow());
      if (value === "month") update(recentWindow(30));
      if (value === "choose") setChoosing(true);
    }}>
      {demo && <><option value="demo">Nov 1 – 14, 2026</option><option value="second">Nov 8 – 14, 2026</option></>}
      <option value="latest">Last 7 days</option>
      <option value="month">Last 30 days</option>
      {current === "custom" && <option value="custom">{rangeLabel(window)}</option>}
      <option value="choose">Choose dates…</option>
    </select></label>
    {choosing && <CustomRange window={window} close={() => setChoosing(false)} update={update} />}
  </>;
}

function CustomRange({ window, update, close }: { window: Window; update: (window: Window) => void; close: () => void }) {
  const [error, setError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const start = Date.parse(`${fields.get("start")}T00:00:00Z`);
    const end = Date.parse(`${fields.get("end")}T00:00:00Z`) + dayMs;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 93 * dayMs) {
      setError("Choose an end date on or after the start date and a range of up to 93 days.");
      return;
    }
    update({ start: new Date(start).toISOString(), end: new Date(end).toISOString() });
    close();
  }
  return <WorkspaceDialog title="Choose report dates" close={close}>
    <form className="share-body custom-range" onSubmit={submit}>
      <p>Dates use UTC and include the entire end day.</p>
      <div className="custom-range-fields">
        <label>Start date<input name="start" type="date" required min="0001-01-01" max="9999-12-30" data-dialog-focus defaultValue={window.start.slice(0, 10)} /></label>
        <label>End date<input name="end" type="date" required min="0001-01-01" max="9999-12-30" defaultValue={new Date(Date.parse(window.end) - 1).toISOString().slice(0, 10)} /></label>
      </div>
      {error && <Notice type="error">{error}</Notice>}
      <button type="submit" className="button primary">Apply dates</button>
    </form>
  </WorkspaceDialog>;
}

export function Overview(props: ReportProps) {
  const search = useSyncExternalStore(subscribeToLocation, () => window.location.search, () => "");
  return <OverviewReport key={search} {...props} params={new URLSearchParams(search)} />;
}

function OverviewReport({ events, connection, project, refresh, params }: ReportProps & { params: URLSearchParams }) {
  const sample = project === demoProject.id;
  const [query, setQuery] = useState<FunnelQuery>(() => ({
    ...defaultQuery, ...defaultWindow(params, project), steps: sample ? defaultSteps : activationSteps,
  }));
  const [selection, select] = useState(() => {
    const focus = Number(params.get("focus") ?? NaN);
    return Number.isInteger(focus) && focus >= 0 && focus < query.steps.length ? focus : undefined;
  });
  const [compare, setCompare] = useState(params.get("compare") === "1");
  const [shareUrl, setShareUrl] = useState("");
  const report = useReport(connection, `/projects/${project}/funnels/query`,
    useMemo(() => funnel(events, query, undefined, project), [events, query, project]), query, refresh);
  const { start, end } = query;
  const dataWindow = useMemo(() => ({ start, end }), [start, end]);
  const health = useReport(connection, `/projects/${project}/overview?${new URLSearchParams(dataWindow)}`,
    useMemo(() => overview(events, dataWindow), [events, dataWindow]), undefined, refresh);
  const summary = health.data;
  const active = report.data;
  const selected = selection ?? largestLossStep(active?.counts ?? []) ?? 0;
  const fact = active?.fact;
  const hasCohort = fact?.eligible != null;

  function share() {
    const url = new URL(window.location.href);
    const linkedProject = url.searchParams.get("project");
    url.search = new URLSearchParams({ start, end, focus: String(selected),
      ...(linkedProject ? { project: linkedProject } : {}), ...(compare ? { compare: "1" } : {}),
    }).toString();
    url.hash = "";
    setShareUrl(url.toString());
  }

  return <>
    <Heading title="Journey overview" description="Follow conversion from the first event to the evidence behind each drop-off.">
      <div className="button-row overview-actions">
        <DateRange window={query} project={project} update={(window) => setQuery({ ...query, ...window })} />
        <button className="button quiet" type="button" aria-haspopup="dialog" onClick={share}><Share2 size={16} /> Share report</button>
      </div>
    </Heading>
    <section className="surface map-surface primary-report">
      <div className="section-bar primary-report-heading">
        <div><h2>{sample ? "From browse to purchase" : "From app open to signup"}</h2>
          <p>{rangeLabel(query)} · UTC · {query.minutes}-minute conversion window</p></div>
        <Link className="button quiet" href={reportLink(project, "funnels", storyParams(query, selected))}><ListFilter size={16} /> Edit funnel</Link>
      </div>
      <Pending report={report} />
      {active && <div className="map-and-evidence">
        <div className="map-main">
          <div className="conversion-heading"><div><span>{sample ? "Checkout conversion" : "Signup conversion"}</span>
            <strong>{formatRate(fact?.conversion_rate ?? null)}</strong></div>
            <p>{hasCohort ? `${number(fact.completed)} of ${number(fact.eligible)} eligible sessions completed` : "Conversion requires enough eligible sessions for this date range."}</p>
          </div>
          <JourneyMap steps={query.steps} counts={active.counts} selected={selected} onSelect={select} />
        </div>
        <Evidence {...active} steps={query.steps} selected={selected} pathHref={reportLink(project, "paths", pathParams(query, selected))} storyHref={reportLink(project, "stories", storyParams(query, selected))} />
      </div>}
    </section>
    {summary?.events === 0 && <section className="surface guidance"><div className="guidance-icon"><BookOpen size={19} /></div>
      <div><h2>No events in this date range</h2><p>Choose a different date range or verify an event in tracking setup.</p></div>
      <Link className="button quiet" href={sdkLink(project)}>Tracking setup</Link>
    </section>}
    <section className="activity-section">
      <div className="plain-heading activity-heading"><div><h2>Activity summary</h2><p>{rangeLabel(query)} · UTC</p></div>
        <button className="button quiet" type="button" onClick={() => setCompare(!compare)} aria-expanded={compare} aria-controls={compare ? "period-comparison" : undefined}>
          <CalendarDays size={16} /> {compare ? "Hide comparison" : "Compare previous period"}
        </button>
      </div>
      <Pending report={health} />
      {summary && <div className="metric-grid">
        <Metric icon={<UsersRound size={18} />} label="Anonymous visitors" value={number(summary.visitors)} detail="Distinct browser IDs" />
        <Metric icon={<Layers3 size={18} />} label="Sessions" value={number(summary.sessions)} detail="30-minute inactivity gap" />
        <Metric icon={<ChartNoAxesColumnIncreasing size={18} />} label="Accepted events" value={number(summary.events)} detail="Validated and deduplicated" />
        <Metric icon={<CheckCircle2 size={18} />} label="Completed sessions" value={number(fact?.completed ?? null)} detail={sample ? "Reached the final checkout step" : "Reached the final signup step"} />
      </div>}
    </section>
    {compare && <Comparison events={events} connection={connection} project={project} refresh={refresh} window={dataWindow} current={summary} />}
    {summary && summary.events > 0 && <ActivityChart days={summary.days} window={dataWindow} />}
    <div className="report-actions">
      <Link className="button quiet" href={reportLink(project, "events")}>Inspect events</Link>
      <Link className="text-link" href={sample ? "/projects/" : sdkLink(project)}>{sample ? "Set up a project" : "Tracking setup"}</Link>
    </div>
    {shareUrl && <ShareReport close={() => setShareUrl("")} url={shareUrl} accessNote={sample ? undefined : connection ? "Recipients need access to the same collector project." : "This project’s data stays in this browser."} />}
  </>;
}

function Comparison({ events, connection, project, refresh, window, current }: ReportProps & { window: Window; current?: ReturnType<typeof overview> }) {
  const previous = useMemo(() => ({
    start: new Date(2 * Date.parse(window.start) - Date.parse(window.end)).toISOString(),
    end: window.start,
  }), [window]);
  const report = useReport(connection, `/projects/${project}/overview?${new URLSearchParams(previous)}`,
    useMemo(() => overview(events, previous), [events, previous]), undefined, refresh);
  return <section id="period-comparison" className="surface">
    <div className="section-bar"><div><h2>Period comparison</h2><p>Equal-length UTC reporting periods.</p></div></div>
    <Pending report={report} />
    {report.data && current && <div className="table-scroll" tabIndex={0} role="region" aria-label="Period metrics">
      <table><caption className="sr-only">Activity comparison between the current and preceding period</caption>
        <thead><tr><th scope="col">Metric</th><th scope="col">{rangeLabel(window)}</th><th scope="col">{rangeLabel(previous)}</th><th scope="col">Change</th></tr></thead>
        <tbody>{([["visitors", "Anonymous visitors"], ["sessions", "Sessions"], ["events", "Accepted events"]] as const).map(([key, label]) =>
          {
            const delta = current[key] - report.data![key];
            return <tr key={key}><th scope="row">{label}</th><td>{number(current[key])}</td><td>{number(report.data![key])}</td>
              <td className="comparison-change">{delta > 0 ? "+" : ""}{number(delta)}</td></tr>;
          })}</tbody>
      </table>
    </div>}
  </section>;
}

function Metric({ icon, label, value, detail }: { icon: ReactNode; label: string; value: string; detail: string }) {
  return <article className="surface metric"><div className="metric-title"><h3>{label}</h3><span>{icon}</span></div>
    <div className="metric-value">{value}</div><p>{detail}</p></article>;
}

function EventSelect({ value, change, options = eventNames, label }: { value: EventName; change: (value: EventName) => void; options?: EventName[]; label?: string }) {
  return <select aria-label={label} value={value} onChange={(event) => change(event.target.value as EventName)}>
    {options.map((name) => <option key={name} value={name}>{eventLabels[name]}</option>)}</select>;
}

export function Funnels(props: ReportProps) {
  const params = useSearchParams();
  return <FunnelBuilder key={params.toString()} {...props} initial={initialQuery(params, props.project)} focus={Number(params.get("focus") ?? 1)} />;
}

function FunnelBuilder({ events, connection, project, refresh, initial, focus }: ReportProps & { initial: FunnelQuery; focus: number }) {
  const [query, setQuery] = useState(initial);
  const [selected, select] = useState(Number.isInteger(focus) && focus >= 0 && focus < initial.steps.length ? focus : 1);
  const report = useReport(connection, `/projects/${project}/funnels/query`,
    useMemo(() => funnel(events, query, undefined, project), [events, query, project]), query, refresh);
  const data = report.data;
  const active = Math.min(selected, query.steps.length - 1);
  function updateSteps(steps: EventName[]) {
    setQuery({ ...query, steps, segment: ["product_viewed", "add_to_cart"].includes(steps[0]) ? query.segment : "all" });
  }
  return <>
    <Heading title="Funnels" description={descriptions.funnels}><DateRange window={query} project={project} update={(window) => setQuery({ ...query, ...window })} /></Heading>
    <section className="surface editor"><div className="section-bar"><div><h2>Funnel definition</h2><p>Events must occur in this order.</p></div></div>
      <div className="editor-body">
        <div className="field-grid">
          <label>Count by<select value={query.entity} onChange={(event) => setQuery({ ...query, entity: event.target.value as Entity })}><option value="session">Sessions</option><option value="visitor">Anonymous visitors</option></select></label>
          <label>Conversion window<select value={query.minutes} onChange={(event) => setQuery({ ...query, minutes: Number(event.target.value) })}>
            {[...new Set([5, 15, 30, 60, 120, 1440, query.minutes])].sort((a, b) => a - b).map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
          </select></label>
          <label>Entry category<select disabled={!["product_viewed", "add_to_cart"].includes(query.steps[0])} value={query.segment}
            onChange={(event) => setQuery({ ...query, segment: event.target.value as Segment })}>
            <option value="all">All categories</option><option value="furniture">Furniture</option><option value="lighting">Lighting</option><option value="textiles">Textiles</option>
          </select></label>
        </div>
        <div className="step-editor">{query.steps.map((step, index) => <div className="step-input" key={index}>
          <span aria-hidden="true">{index + 1}</span>
          <EventSelect label={`Step ${index + 1}`} value={step} change={(name) => updateSteps(query.steps.map((item, i) => i === index ? name : item))} />
          <button className="icon-button" type="button" aria-label={`Remove step ${index + 1}`} disabled={query.steps.length <= 2}
            onClick={() => updateSteps(query.steps.filter((_, i) => i !== index))}><X size={16} /></button>
        </div>)}
        <button className="button quiet" type="button" disabled={query.steps.length >= 6} onClick={() => updateSteps([...query.steps, project === demoProject.id ? "purchase_completed" : "signup_completed"])}><Plus size={15} /> Add step</button>
        </div>
      </div>
    </section>
    <section className="surface map-surface"><div className="section-bar"><div><h2>Conversion results</h2><p>{data ? storyText(data.fact) : "Eligible starters and completions"}</p></div></div>
      <Pending report={report} />
      {data && <><div className="map-and-evidence"><div className="map-main">
        <JourneyMap steps={query.steps} counts={data.counts} selected={active} onSelect={select} />
        <div className="map-legend"><span><Clock3 size={14} /> {data.immature === null ? "Immature count withheld when small" : `${data.immature} immature ${query.entity}s`}</span></div>
      </div><Evidence {...data} steps={query.steps} selected={active} pathHref={reportLink(project, "paths", pathParams(query, active))} storyHref={reportLink(project, "stories", storyParams(query, active))} /></div>
      <details className="panel-details"><summary>Metric definition and caveats</summary><ul>{data.fact.caveats.map((caveat) => <li key={caveat}>{caveat}</li>)}</ul>
      <p>Each {query.entity} is counted once at the furthest level reached. Repeated starts get a new window. A session ends at a gap of 30 minutes or more. Visitor funnels can cross session boundaries.</p></details></>}
    </section>
    {data && <RevenueOpportunity fact={data.fact} counts={data.counts} selected={active} />}
    <div className="report-actions"><Link className="text-link" href={reportLink(project, "activation", activationParams(query))}><Clock3 size={17} /> Measure time from {eventLabels[query.steps[0]].toLowerCase()} to {eventLabels[query.steps.at(-1)!].toLowerCase()}</Link></div>
  </>;
}

export function Paths(props: ReportProps) {
  const params = useSearchParams();
  return <PathBuilder key={params.toString()} {...props} initial={params} />;
}

function PathBuilder({ events, connection, project, refresh, initial }: ReportProps & { initial: URLSearchParams }) {
  const requested = initial.get("anchor") as EventName;
  const [query, setQuery] = useState<PathQuery>({ ...defaultWindow(initial, project),
    anchor: eventNames.includes(requested) && requested !== "page_viewed" ? requested : project === demoProject.id ? "checkout_started" : "app_opened", direction: "after", depth: 3, minimum: 5 });
  const data = useReport(connection, `/projects/${project}/paths/query`, useMemo(() => paths(events, query), [events, query]), query, refresh);
  return <>
    <Heading title="Journey paths" description={descriptions.paths}><DateRange window={query} project={project} update={(window) => setQuery({ ...query, ...window })} /></Heading>
    <section className="surface editor"><div className="section-bar"><div><h2>Path definition</h2><p>One anchor per session. Page views are filtered from transitions.</p></div></div>
      <div className="editor-body field-grid path-fields">
        <label>Anchor event<EventSelect value={query.anchor} change={(anchor) => setQuery({ ...query, anchor })} options={eventNames.filter((name) => name !== "page_viewed")} /></label>
        <label>Direction<select value={query.direction} onChange={(event) => setQuery({ ...query, direction: event.target.value as PathQuery["direction"] })}><option value="after">After the anchor</option><option value="before">Before the anchor</option></select></label>
        <label>Maximum transitions<select value={query.depth} onChange={(event) => setQuery({ ...query, depth: Number(event.target.value) })}>{[1, 2, 3, 4].map((depth) => <option key={depth}>{depth}</option>)}</select></label>
        <label>Minimum branch count<select value={query.minimum} onChange={(event) => setQuery({ ...query, minimum: Number(event.target.value) })}>{[5, 10, 25, 50, 100].map((minimum) => <option key={minimum}>{minimum}</option>)}</select></label>
      </div>
    </section>
    <section className="surface"><div className="section-bar"><div><h2>Path graph</h2><p>{data.data?.anchored === null ? "Anchor cohort below threshold" : `${number(data.data?.anchored ?? null)} anchored sessions`} <span className="separator">·</span> Minimum {query.minimum} per displayed branch</p></div><Route size={20} className="muted" /></div>
      <Pending report={data} />
      {data.data && (data.data.edges.length ? <>
        <PathGraph edges={data.data.edges} />
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Journey transitions"><table><caption>Visible transitions {query.direction} {eventLabels[query.anchor].toLowerCase()}</caption><thead><tr><th scope="col">Distance</th><th scope="col">From</th><th scope="col">To</th><th scope="col">Transitions</th></tr></thead>
          <tbody>{data.data.edges.map((edge) => <tr key={`${edge.level}-${edge.from}-${edge.to}`}><td>{edge.level + 1}</td><td>{pathLabel(edge.from)}</td><td>{pathLabel(edge.to)}</td><td className="mono">{number(edge.count)}</td></tr>)}</tbody>
        </table></div></> : <Empty>No transitions meet the selected display threshold.</Empty>)}
      <div className="panel-foot">Small branches share an Other node when their combined count meets the threshold. {data.data?.withheld && "Some branches are withheld."}</div>
    </section>
  </>;
}

const pathLabel = (value: EventName | "Other") => value === "Other" ? value : eventLabels[value];

function PathGraph({ edges }: { edges: ReturnType<typeof paths>["edges"] }) {
  const columns = Array.from({ length: Math.max(...edges.map((edge) => edge.level)) + 2 }, () => new Set<EventName | "Other">());
  edges.forEach((edge) => { columns[edge.level].add(edge.from); columns[edge.level + 1].add(edge.to); });
  const nodeWidth = 155;
  const step = 219;
  const height = Math.max(149, Math.max(...columns.map((column) => column.size)) * 64 + 34);
  const width = (columns.length - 1) * step + nodeWidth + 44;
  const maximum = Math.max(...edges.map((edge) => edge.count));
  const nodeX = (level: number) => 22 + level * step;
  const nodeY = (level: number, name: EventName | "Other") => (height - columns[level].size * 58) / 2 + [...columns[level]].indexOf(name) * 58 + 29;
  return <div className="graph-scroll" tabIndex={0} role="region" aria-label="Scrollable path graph"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Directed journey graph. Exact counts are available in the transitions table.">
    <g fill="none">{edges.map((edge) => {
      const x1 = nodeX(edge.level) + nodeWidth, x2 = nodeX(edge.level + 1);
      const y1 = nodeY(edge.level, edge.from), y2 = nodeY(edge.level + 1, edge.to);
      return <path key={`${edge.level}-${edge.from}-${edge.to}`} d={`M ${x1} ${y1} C ${x1 + 30} ${y1}, ${x2 - 30} ${y2}, ${x2} ${y2}`}
        stroke={edge.to === "Other" ? "#b2866c" : "#5aa88e"} opacity=".53" strokeWidth={3 + edge.count / maximum * 17}><title>{`${pathLabel(edge.from)} to ${pathLabel(edge.to)}, ${edge.count} transitions`}</title></path>;
    })}</g>
    {columns.flatMap((values, level) => [...values].map((value) => <g key={`${level}-${value}`}>
      <rect x={nodeX(level)} y={nodeY(level, value) - 19} width={nodeWidth} height="38" rx="7" />
      <text x={nodeX(level) + nodeWidth / 2} y={nodeY(level, value)} dominantBaseline="middle" textAnchor="middle">{pathLabel(value)}</text>
    </g>))}
  </svg></div>;
}

export function Retention({ events, connection, project, refresh }: ReportProps) {
  const [query, setQuery] = useState<RetentionQuery>({
    ...defaultWindow(new URLSearchParams(), project),
    cohort: project === demoProject.id ? "product_viewed" : "app_opened",
    returning: project === demoProject.id ? "product_viewed" : "app_opened", interval: "day",
  });
  const data = useReport(connection, `/projects/${project}/retention/query`, useMemo(() => retention(events, query), [events, query]), query, refresh);
  const size = query.interval === "day" ? 7 : 4;
  return <>
    <Heading title="Retention" description={descriptions.retention}><DateRange window={query} project={project} update={(window) => setQuery({ ...query, ...window })} /></Heading>
    <section className="surface editor"><div className="section-bar"><div><h2>Cohort definition</h2><p>Each visitor joins the cohort of their first observed entry event.</p></div></div>
      <div className="editor-body field-grid"><label>Entry event<EventSelect value={query.cohort} change={(cohort) => setQuery({ ...query, cohort })} /></label>
        <label>Return event<EventSelect value={query.returning} change={(returning) => setQuery({ ...query, returning })} /></label>
        <label>Interval<select value={query.interval} onChange={(event) => setQuery({ ...query, interval: event.target.value as RetentionQuery["interval"] })}><option value="day">Daily</option><option value="week">Weekly · Monday start</option></select></label></div>
    </section>
    <section className="surface"><div className="section-bar"><div><h2>Return by cohort</h2><p>Unique returning visitors divided by eligible cohort size.</p></div></div><Pending report={data} />
      {data.data && (data.data.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Retention data"><table className="heat-table"><caption className="sr-only">Retention rates and counts by cohort. Dashes indicate unavailable cohorts or intervals.</caption>
        <thead><tr><th scope="col">Cohort start</th><th scope="col">Visitors</th>{Array.from({ length: size }, (_, index) => <th key={index} scope="col">{query.interval === "day" ? "Day" : "Week"} {index + 1}</th>)}</tr></thead>
        <tbody>{data.data.map((row) => <tr key={row.date}><th scope="row">{date(row.date)}</th><td>{number(row.size)}</td>
          {row.counts.map((count, index) => { const rate = count !== null && row.size ? count / row.size : null;
            return <td key={index}><span className={`heat heat-${Math.round((rate ?? 0) * 5)}`}>{formatRate(rate)}{rate !== null && <small>{count}/{row.size}</small>}</span></td>; })}</tr>)}</tbody>
        </table></div> : <Empty>No cohorts have a qualifying entry event in this date range.</Empty>)}
        <div className="panel-foot">Intervals use UTC. Unfinished intervals and cohorts below five visitors are withheld.</div>
    </section>
  </>;
}

export function Stories(props: ReportProps & { stories: Story[]; changed: () => void }) {
  const params = useSearchParams();
  return <StoryEditor key={params.toString()} {...props} query={initialQuery(params, props.project)} focus={Number(params.get("focus"))} />;
}

function StoryEditor({ events, connection, project, refresh, stories, changed, query, focus }: ReportProps & { stories: Story[]; changed: () => void; query: FunnelQuery; focus: number }) {
  const [annotation, setAnnotation] = useState("");
  const [message, feedback] = useState<{ text: string; error?: boolean }>();
  const [saving, setSaving] = useState(false);
  const report = useReport(connection, `/projects/${project}/funnels/query`, useMemo(() => funnel(events, query, undefined, project), [events, query, project]), query, refresh);
  const pinned = useReport(connection, `/projects/${project}/stories`, stories, undefined, refresh);
  const fact = report.data?.fact;
  const steps = report.data?.counts;
  const before = steps?.[focus - 1];
  const after = steps?.[focus];
  async function pin() {
    if (!fact || fact.eligible === null) return;
    setSaving(true);
    try {
      if (connection) await api(`/projects/${project}/stories`, connection, { query, annotation });
      else await pinDemo(fact, annotation);
      feedback({ text: "Evidence story pinned." });
      setAnnotation("");
      changed();
    } catch (error) {
      feedback({ text: (error as Error).message, error: true });
    } finally {
      setSaving(false);
    }
  }
  return <>
    <Heading title="Evidence stories" description={descriptions.stories} />
    <section className="surface"><div className="section-bar"><div><h2>Funnel observation</h2><p>{rangeLabel(query)} <span className="separator">·</span> UTC</p></div><FileText size={20} className="muted" /></div>
      <Pending report={report} />
      {fact && <div className="story-grid"><article className="story-observation"><h3>{storyText(fact)}</h3>
        {Number.isInteger(focus) && focus > 0 && before && after != null && <p><strong>{number(before - after)} of {number(before)} {query.entity}s</strong> that reached {eventLabels[query.steps[focus - 1]].toLowerCase()} did not reach {eventLabels[query.steps[focus]].toLowerCase()} within the conversion window.</p>}
        {steps && fact.eligible && <div className="story-bars">{query.steps.map((step, index) => { const Icon = icons[step];
          return <div key={`${step}-${index}`}><span><Icon size={15} />{eventLabels[step]}</span><Progress value={(steps[index] ?? 0) / fact.eligible!} /><b>{number(steps[index])}</b></div>;
        })}</div>}
        <h4>Alternative explanation</h4><p>A session may end or the next event may be missing from the tracking plan. The sequence gives no evidence of a visitor’s intent.</p>
        <h4>Next experiment</h4><p>Verify the expected event sequence on a controlled session and compare the logs with the tracking plan.</p>
        <Link className="text-link" href={reportLink(project, "funnels", queryParams(query))}><GitBranch size={17} /> Reopen source query</Link>
      </article><aside className="story-provenance"><h3>Fact ledger</h3><dl><dt>Query version</dt><dd>{fact.query_version}</dd><dt>Fact ID</dt><dd>{fact.id}</dd><dt>Source events</dt><dd>{number(fact.source_event_count)}</dd>
        <dt>Last receipt in window</dt><dd>{fact.source_watermark ?? "Unavailable"}</dd></dl>
        <label>Analyst annotation<textarea placeholder="Add an observation or follow-up…" value={annotation} maxLength={500} onChange={(event) => setAnnotation(event.target.value)} /></label>
        <div className="button-row"><button className="button primary" type="button" disabled={saving || fact.eligible === null || connection?.role === "viewer"} onClick={() => void pin()}>{saving ? "Saving…" : "Pin story"}</button>
          <button className="button quiet" type="button" disabled={fact.eligible === null} onClick={() => exportFact(fact)}><Download size={15} /> Export JSON</button></div>
        {message && <Notice type={message.error ? "error" : "success"}>{message.text}</Notice>}
        <details><summary>Evidence limitations</summary><ul>{fact.caveats.map((caveat) => <li key={caveat}>{caveat}</li>)}</ul></details>
      </aside></div>}
    </section>
    <section className="surface"><div className="section-bar"><div><h2>Pinned stories</h2><p>Saved observations and analyst notes.</p></div></div><Pending report={pinned} />
      {pinned.data && (pinned.data.length ? pinned.data.map((story) => <article className="pinned-story" key={story.id}><div>
        <h3>{storyText(story.fact)}</h3>{story.annotation && <p>{story.annotation}</p>}<p className="muted">{rangeLabel(story.fact.query)} · {story.fact.id}</p>
      </div><div className="button-row"><Link className="button quiet" href={reportLink(project, "funnels", queryParams(story.fact.query))}>Source query</Link>
        <button className="button quiet" onClick={() => exportFact(story.fact)}><Download size={15} /> Export</button></div></article>) : <Empty>Pin an observation to save it here.</Empty>)}
    </section>
  </>;
}
