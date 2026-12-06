"use client";

import { useId, useState } from "react";
import { eventLabels, formatRate, type Fact } from "../../../packages/analytics";
import { decimalHundredths, revenueScenario } from "./revenue-scenario";
import { Empty, number, rangeLabel } from "./ui";

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const estimates = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
function money(cents: bigint) {
  return `${dollars.format(cents / 100n)}.${String(cents % 100n).padStart(2, "0")}`;
}

export function RevenueOpportunity({ fact, counts, selected }: { fact: Fact; counts: (number | null)[]; selected: number }) {
  const [uplift, setUplift] = useState("1");
  const [value, setValue] = useState("");
  const id = useId();
  const { query, completed } = fact;
  const entered = counts[selected - 1];
  const reached = counts[selected];
  const finalStage = selected === counts.length - 1;
  const units = query.entity === "session" ? "sessions" : "anonymous visitors";
  const available = entered != null && entered > 0 && reached != null && completed != null && (finalStage || reached > 0);
  const upliftBp = decimalHundredths(uplift, 10_000);
  const valueCents = decimalHundredths(value, 100_000_000);
  const invalidUplift = uplift !== "" && upliftBp === null;
  const invalidValue = value !== "" && valueCents === null;
  const scenario = available && upliftBp !== null && valueCents !== null
    ? revenueScenario(entered, reached, completed, finalStage, upliftBp, valueCents)
    : null;

  return <section id="revenue-opportunity" className="surface" aria-labelledby={id}>
    <div className="section-bar"><div><h2 id={id}>Funnel revenue opportunity</h2><p>Estimate how a change at one transition could affect revenue.</p></div></div>
    {!available ? <Empty>{selected === 0 ? "Select a funnel step after the entry step." :
      "This transition needs visible counts and, for an intermediate step, a measured downstream conversion rate."}</Empty> : <>
      <div className="revenue-scenario">
        <div className="revenue-inputs">
          <div><h3>{eventLabels[query.steps[selected - 1]]} → {eventLabels[query.steps[selected]]}</h3>
            <p>{number(reached)} of {number(entered)} {units} reached this step ({formatRate(reached / entered)}).</p></div>
          <label>Hypothetical uplift (percentage points)
            <input type="number" min={0} max={100} step="0.01" value={uplift} aria-invalid={invalidUplift}
              onChange={(event) => setUplift(event.target.value)} />
          </label>
          {invalidUplift && <p role="alert">Enter an uplift from 0 to 100 percentage points, with up to two decimal places.</p>}
          <label>Expected value per final conversion (USD)
            <input type="number" min={0} max={1_000_000} step="0.01" placeholder="50.00" value={value} aria-invalid={invalidValue}
              onChange={(event) => setValue(event.target.value)} />
          </label>
          {invalidValue && <p role="alert">Enter a value from $0 to $1,000,000, with up to two decimal places.</p>}
        </div>
        <div className="revenue-results" aria-live="polite">
          {scenario ? <>
            <div><span>Estimated additional revenue</span><strong>{money(scenario.additionalRevenueCents)}</strong></div>
            <dl><dt>Baseline at assumed value</dt><dd>{money(scenario.baselineRevenueCents)}</dd>
              <dt>Expected additional {units} at step</dt><dd>{estimates.format(scenario.additionalStage)}</dd>
              <dt>Expected additional final conversions</dt><dd>{estimates.format(scenario.additionalFinal)}</dd>
              <dt>Downstream completion rate held constant</dt><dd>{formatRate(scenario.downstreamRate)}</dd></dl>
            {scenario.capped && <p>Uplift capped at 100% stage conversion.</p>}
          </> : <p>Enter both assumptions to calculate a scenario.</p>}
        </div>
      </div>
      <div className="panel-foot revenue-source">
        <p>Estimates apply to {rangeLabel(query)} UTC using {number(completed)} observed final conversions. The scenario holds downstream completion constant and assumes one transaction per final conversion. Validate uplift with a controlled experiment.</p>
        <code>{fact.id}</code>
      </div>
    </>}
  </section>;
}
