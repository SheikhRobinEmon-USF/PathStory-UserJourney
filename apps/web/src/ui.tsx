import { ArrowDownRight, ChevronRight, CircleHelp, CirclePlay, Database, GitBranch, NotebookPen, ShoppingBag, ShoppingCart, CreditCard, PackageCheck, Truck, PanelTop, UserPlus, UserRoundCheck } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { eventLabels, formatRate, storyText, type EventName, type Fact, type Window } from "../../../packages/analytics";

export const icons = {
  product_viewed: ShoppingBag, add_to_cart: ShoppingCart, checkout_started: CreditCard,
  purchase_completed: PackageCheck, shipping_viewed: Truck, page_viewed: PanelTop,
  app_opened: CirclePlay, signup_started: UserPlus, signup_completed: UserRoundCheck,
};

export const number = (value: number | null) => value === null ? "—" : new Intl.NumberFormat("en-US").format(value);
// ICU versions disagree on spacing: Node emits thin and narrow no-break spaces in ranges and times,
// while browsers emit ordinary spaces. Normalize so prerendered and hydrated text match exactly.
const plainSpaces = (text: string) => text.replace(/[\u2009\u202f]/g, " ");
export const date = (value: string, options?: Intl.DateTimeFormatOptions) =>
  plainSpaces(new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...options }).format(new Date(value)));
export const rangeLabel = (window: Window) => plainSpaces(new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", month: "short", day: "numeric", year: "numeric",
}).formatRange(new Date(window.start), new Date(Date.parse(window.end) - 1)));

export function Notice({ children, type = "neutral" }: { children: ReactNode; type?: "neutral" | "error" | "success" }) {
  return <p className={`notice ${type}`} role={type === "error" ? "alert" : "status"}>{children}</p>;
}

export function Pending({ report }: { report: { loading: boolean; error?: string } }) {
  if (report.error) return <Notice type="error">{report.error}</Notice>;
  if (report.loading) return <Notice>Loading report…</Notice>;
  return null;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty"><CircleHelp size={21} /><p>{children}</p></div>;
}

export function Heading({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return <section className="page-heading"><div><h1>{title}</h1><p>{description}</p></div>{children}</section>;
}

export function largestLossStep(counts: (number | null)[]) {
  let largest = 0;
  let step: number | undefined;
  counts.forEach((count, index) => {
    const prior = counts[index - 1];
    if (prior != null && count != null && prior - count > largest) {
      largest = prior - count;
      step = index;
    }
  });
  return step;
}

export function JourneyMap({ steps, counts, selected, onSelect }: { steps: EventName[]; counts: (number | null)[]; selected: number; onSelect: (index: number) => void }) {
  const largestIndex = largestLossStep(counts);
  return <ol className="journey-map" aria-label="Ordered funnel steps">
      {steps.map((step, index) => {
        const Icon = icons[step];
        const amount = counts[index];
        const origin = counts[0];
        const rate = origin && amount != null ? amount / origin : null;
        return <li className="map-stage" key={`${step}-${index}`}>
          <button type="button" className={`stage-card ${selected === index ? "selected-stage" : ""}`} aria-pressed={selected === index} onClick={() => onSelect(index)}>
            <span className={`stage-icon ${index === steps.length - 1 ? "stage-success" : ""}`}><Icon size={17} strokeWidth={1.85} /></span>
            <span className="stage-label"><strong>{eventLabels[step]}</strong>
              {index === largestIndex && <small>Largest drop-off</small>}</span>
            <span className="stage-track" aria-hidden="true"><span style={{ width: `${(rate ?? 0) * 100}%` }} /></span>
            <span className="stage-value"><strong>{number(amount)}</strong><span>{rate === null ? "Withheld" : `${formatRate(rate)} of starters`}</span></span>
            <ChevronRight className="stage-chevron" size={16} aria-hidden="true" />
          </button>
        </li>;
      })}
  </ol>;
}

export function Evidence({ fact, steps, counts, selected, pathHref, storyHref }: {
  fact: Fact; steps: EventName[]; counts: (number | null)[]; selected: number; pathHref: string; storyHref: string;
}) {
  const dropOffTitles: Record<EventName, string> = {
    product_viewed: "Product view drop-off", add_to_cart: "Cart drop-off", checkout_started: "Checkout drop-off",
    purchase_completed: "Purchase drop-off", shipping_viewed: "Shipping drop-off", page_viewed: "Page view drop-off",
    app_opened: "App open drop-off", signup_started: "Signup start drop-off", signup_completed: "Signup completion drop-off",
  };
  const current = counts[selected];
  const previous = counts[selected - 1];
  const lost = previous !== null && previous !== undefined && current !== null ? previous - current : null;
  const rate = previous && lost !== null ? lost / previous : null;
  const canExplore = steps[Math.max(0, selected - 1)] !== "page_viewed";
  return <aside className="evidence">
    <div className="evidence-label"><NotebookPen size={17} /> Step evidence</div>
    <div className="evidence-reading" aria-live="polite">
    <h3>{selected === 0 ? "Funnel entry" : dropOffTitles[steps[selected]]}</h3>
    <p>{selected === 0 ? "Eligible starters with a complete observation window." : `From ${eventLabels[steps[selected - 1]].toLowerCase()} to ${eventLabels[steps[selected]].toLowerCase()}.`}</p>
    <div className={`evidence-numbers ${lost ? "evidence-loss" : ""}`}>
      <div className="evidence-big">{number(selected === 0 ? current : lost)}{Boolean(lost) && <ArrowDownRight size={22} />}</div>
      <div>{fact.eligible === null ? "Cohort below reporting threshold" : selected === 0 ? `eligible ${fact.query.entity}s` : rate === null ? "No eligible entities at the preceding step" : `${formatRate(rate)} of ${number(previous)} ${fact.query.entity}s did not reach this step`}</div>
    </div>
    </div>
    <div className="evidence-source">
      <Database size={15} /><span>{number(fact.source_event_count)} source events · {fact.query_version}</span>
    </div>
    <div className="evidence-actions">
      {canExplore ? <Link className="button primary" href={pathHref}><GitBranch size={16} /> Explore paths</Link> : <p>Path reports exclude page views.</p>}
      <Link className="text-link" href={storyHref}>Open evidence story</Link>
    </div>
    {canExplore && <p className="path-scope">Paths use all sessions with the anchor event in this date range.</p>}
  </aside>;
}

export function Progress({ value, className = "" }: { value: number; className?: string }) {
  return <span aria-hidden="true" className={`progress-track ${className}`}><span style={{ "--progress": `${value * 100}%` } as CSSProperties} /></span>;
}

export function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportFact(fact: Fact) {
  download(`pathstory-${fact.id}.json`, { fact, observation: storyText(fact) });
}

export function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <article className="surface metric"><h3 className="metric-title">{label}</h3>
    <div className="metric-value">{value}</div><p>{detail}</p></article>;
}
