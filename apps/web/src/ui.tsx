import { ArrowDownRight, ArrowRight, CircleHelp, Database, GitBranch, NotebookPen, ShoppingBag, ShoppingCart, CreditCard, PackageCheck, Truck, PanelTop } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { eventLabels, formatRate, storyText, type EventName, type Fact, type Window } from "../../../packages/analytics";

export const icons = {
  product_viewed: ShoppingBag, add_to_cart: ShoppingCart, checkout_started: CreditCard,
  purchase_completed: PackageCheck, shipping_viewed: Truck, page_viewed: PanelTop,
};

export const number = (value: number | null) => value === null ? "—" : new Intl.NumberFormat("en-US").format(value);
export const date = (value: string, options?: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...options }).format(new Date(value));
export const rangeLabel = (window: Window) =>
  `${date(window.start)} – ${date(new Date(Date.parse(window.end) - 1).toISOString())}, ${new Date(window.end).getUTCFullYear()}`;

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

export function JourneyMap({ steps, counts, selected, onSelect }: { steps: EventName[]; counts: (number | null)[]; selected: number; onSelect: (index: number) => void }) {
  return <div className="journey-map">
    <div className="map-paper">
      {steps.map((step, index) => {
        const Icon = icons[step];
        const amount = counts[index];
        const origin = counts[0];
        const rate = origin && amount !== null ? amount / origin : null;
        return <div className="map-stage" key={`${step}-${index}`}>
          {index > 0 && <div className={`map-wire ${selected === index ? "wire-selected" : ""}`} aria-hidden="true"><ArrowRight size={13} /></div>}
          <button type="button" className={`stage-card ${selected === index ? "selected-stage" : ""}`} aria-pressed={selected === index} onClick={() => onSelect(index)}>
            <span className={`stage-icon ${index === steps.length - 1 ? "stage-success" : ""}`}><Icon size={17} strokeWidth={1.85} /></span>
            <strong>{eventLabels[step]}</strong>
            <span className="stage-count">{number(amount)}</span>
            <span className="stage-rate">{rate === null ? "No eligible cohort" : `${formatRate(rate)} of starters`}</span>
            <span className="stage-track" aria-hidden="true"><span style={{ width: `${(rate ?? 0) * 100}%` }} /></span>
          </button>
        </div>;
      })}
    </div>
  </div>;
}

export function Evidence({ fact, steps, counts, selected, pathHref, storyHref }: {
  fact: Fact; steps: EventName[]; counts: (number | null)[]; selected: number; pathHref: string; storyHref: string;
}) {
  const dropOffTitles: Record<EventName, string> = {
    product_viewed: "Product view drop-off", add_to_cart: "Cart drop-off", checkout_started: "Checkout drop-off",
    purchase_completed: "Purchase drop-off", shipping_viewed: "Shipping drop-off", page_viewed: "Page view drop-off",
  };
  const current = counts[selected];
  const previous = counts[selected - 1];
  const lost = previous !== null && previous !== undefined && current !== null ? previous - current : null;
  const rate = previous && lost !== null ? lost / previous : null;
  return <aside className="evidence">
    <div className="eyebrow evidence-label"><NotebookPen size={15} /> Evidence</div>
    <h3>{selected === 0 ? "Funnel entry" : dropOffTitles[steps[selected]]}</h3>
    <p>{selected === 0 ? "Eligible starters with a complete observation window." : `${eventLabels[steps[selected - 1]]} to ${eventLabels[steps[selected]].toLowerCase()}.`}</p>
    <div className="evidence-numbers">
      <div className={selected === 0 ? "evidence-big" : "evidence-big coral"}>{number(selected === 0 ? current : lost)}{selected > 0 && <ArrowDownRight size={21} />}</div>
      <div>{selected === 0 ? `eligible ${fact.query.entity}s` : `${formatRate(rate)} did not reach this step`}</div>
    </div>
    <div className="evidence-source">
      <Database size={14} /><span>{fact.query_version} <b>·</b> {number(fact.source_event_count)} events</span>
    </div>
    <div className="evidence-actions">
      <Link className="button primary" href={pathHref}><GitBranch size={15} /> Explore paths</Link>
      <Link className="text-link" href={storyHref}>Open evidence story <ArrowRight size={14} /></Link>
    </div>
  </aside>;
}

export function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  const points = values.map((value, index) => `${index / Math.max(1, values.length - 1) * 142},${32 - value / max * 26}`).join(" ");
  return <svg className="sparkline" viewBox="0 0 142 37" role="img" aria-label="Daily event totals trend">
    <path d="M0 35H142" stroke="currentColor" opacity=".2" />
    <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
  </svg>;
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
