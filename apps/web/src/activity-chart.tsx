"use client";

import { useMemo, useRef, useState, type CSSProperties } from "react";
import { dayMs, type Window } from "../../../packages/analytics";
import { date, number } from "./ui";

type Day = { day: string; count: number };

function periodDays(records: Day[], window: Window): Day[] {
  const counts = new Map(records.map(({ day, count }) => [day, count]));
  const firstDay = Math.floor(Date.parse(window.start) / dayMs) * dayMs;
  const end = Date.parse(window.end);
  const result: Day[] = [];
  for (let timestamp = firstDay; timestamp < end; timestamp += dayMs) {
    const day = new Date(timestamp).toISOString().slice(0, 10);
    result.push({ day, count: counts.get(day) ?? 0 });
  }
  return result;
}

export function ActivityChart({ days, window }: { days: Day[]; window: Window }) {
  const points = useMemo(() => periodDays(days, window), [days, window]);
  const [inspectedDay, setInspectedDay] = useState<string>();
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const top = Math.max(1, ...points.map((point) => point.count));
  const roundTo = 10 ** Math.floor(Math.log10(top));
  const ceiling = Math.max(4, Math.ceil(top / roundTo) * roundTo);
  const selected = points.findIndex((point) => point.day === inspectedDay);
  const active = selected >= 0 ? selected : Math.max(0, points.length - 1);
  const current = points[active];
  const ticks = [0, Math.round((points.length - 1) / 3), Math.round((points.length - 1) * 2 / 3), points.length - 1];
  return <section className="surface activity-chart" aria-labelledby="event-activity-heading">
    <div className="section-bar">
      <div><h2 id="event-activity-heading">Event activity</h2><p>Accepted events by day · UTC</p></div>
      {current && <div className="activity-reading"><span>{date(current.day)}</span><output>{number(current.count)} events</output></div>}
    </div>
    <div className="chart-content">
      <div className="chart-rows">
        <div className="chart-scale" aria-hidden="true">{[ceiling, Math.round(ceiling / 2), 0].map((amount) => <span key={amount}>{amount}</span>)}</div>
        <div className="chart-bars" role="group" aria-label="Daily event counts" style={{ "--columns": points.length } as CSSProperties}>
          {points.map((point, index) => <button
            key={point.day} type="button" className={`chart-bar ${index === active ? "active-bar" : ""}`}
            ref={(element) => { buttons.current[index] = element; }}
            tabIndex={index === active ? 0 : -1}
            aria-label={`${date(point.day)}, ${number(point.count)} accepted events`}
            aria-pressed={index === active}
            onFocus={() => setInspectedDay(point.day)}
            onClick={() => setInspectedDay(point.day)}
            onKeyDown={(event) => {
              const next = event.key === "ArrowLeft" ? index - 1 : event.key === "ArrowRight" ? index + 1 :
                event.key === "Home" ? 0 : event.key === "End" ? points.length - 1 : index;
              if (next === index || next < 0 || next >= points.length) return;
              event.preventDefault();
              buttons.current[next]?.focus();
            }}>
            <span style={{ "--bar-height": `${point.count / ceiling * 100}%` } as CSSProperties} />
          </button>)}
        </div>
      </div>
      <div className="chart-dates" aria-hidden="true">
        {[...new Set(ticks)].map((index) => points[index] && <span key={index}>{date(points[index].day)}</span>)}
      </div>
      <details className="chart-data"><summary>View daily totals</summary>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Daily event totals table">
          <table><caption className="sr-only">Accepted events for each UTC day in the selected window</caption>
            <thead><tr><th scope="col">Date</th><th scope="col">Accepted events</th></tr></thead>
            <tbody>{points.map((point) => <tr key={point.day}><th scope="row">{date(point.day, { year: "numeric" })}</th><td>{number(point.count)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  </section>;
}
