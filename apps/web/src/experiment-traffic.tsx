"use client";

import { useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import {
  assignmentExamples, checkAllocation, exampleAssignments, maxAssignmentFileBytes, minimumExpected,
  sampleRatioThreshold, readAssignments, type Assignments,
} from "./traffic-integrity";
import { Heading, Notice, number } from "./ui";

const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const percent = (share: number) => `${decimal.format(share)}%`;
type Imported = { assignments: Assignments; label: string };

export function ExperimentTraffic() {
  const [expected, setExpected] = useState("50");
  const [imported, setImported] = useState<Imported>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const expectedA = Number(expected);
  const valid = /^\d{1,2}(?:\.\d{1,2})?$/.test(expected) && expectedA >= 0.01 && expectedA <= 99.99;
  const result = imported && valid ? checkAllocation(imported.assignments.counts, expectedA) : undefined;

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const id = ++request.current;
    setImported(undefined);
    setError("");
    setLoading(true);
    try {
      if (file.size > maxAssignmentFileBytes) throw new Error("Use a CSV file of 4 MiB or less.");
      const assignments = readAssignments(await file.text());
      if (id === request.current) setImported({ assignments, label: "Imported assignments" });
    } catch (cause) {
      if (id === request.current) setError(cause instanceof Error ? cause.message : "The CSV could not be read.");
    } finally {
      if (id === request.current) setLoading(false);
    }
  }

  function loadExample(example: (typeof assignmentExamples)[number]) {
    request.current++;
    setError("");
    setLoading(false);
    setExpected(String(example.expectedA));
    setImported({ assignments: exampleAssignments(example), label: `Synthetic example · ${example.name}` });
  }

  return <>
    <Heading title="Experiment Traffic Integrity Monitor" description="Check whether observed A/B assignments match the planned split before interpreting experiment results." />
    <section className="surface" aria-label="Experiment inputs">
      <div className="section-bar"><div><h2>Experiment inputs</h2><p>Use one experiment and a single reporting window.</p></div></div>
      <div className="editor-body integrity-inputs">
        <div className="field-grid">
          <label>Expected allocation to A (%)
            <input type="number" min="0.01" max="99.99" step="0.01" value={expected}
              aria-invalid={!valid} aria-describedby="allocation-help" onChange={(event) => setExpected(event.target.value)} />
          </label>
          <label>Import assignment CSV
            <input type="file" accept=".csv,text/csv" aria-describedby="csv-help" onChange={(event) => void upload(event)} />
          </label>
        </div>
        <p className="muted" id="allocation-help">{valid ? `Variant B receives the remaining ${percent(100 - expectedA)}.` : "Enter 0.01% to 99.99% using up to two decimal places."}</p>
        <p className="muted" id="csv-help">CSV header: <code>unit_id,variant</code>. Use pseudonymous IDs and variant A or B. The file is processed in this browser.</p>
        <div className="button-row">{assignmentExamples.map((example) =>
          <button key={example.name} type="button" className="button quiet" onClick={() => loadExample(example)}>{example.name}</button>)}</div>
        {loading && <Notice>Reading assignments…</Notice>}
        {error && <Notice type="error">{error}</Notice>}
      </div>
    </section>
    <section className="surface" aria-labelledby="integrity-results">
      <div className="section-bar"><div><h2 id="integrity-results">Allocation integrity</h2>{imported && <p>{imported.label}</p>}</div></div>
      <div className="editor-body integrity-inputs" aria-live="polite">
        {result && imported ? <>
          {result.status === "mismatch" && <Notice type="error">Sample ratio mismatch. Investigate traffic imbalance before interpreting results.</Notice>}
          {result.status === "insufficient" && <Notice>Insufficient sample. Each variant needs at least five expected assignments.</Notice>}
          {result.status === "within-threshold" && <Notice type={imported.assignments.conflictingUnits ? "neutral" : "success"}>
            {imported.assignments.conflictingUnits ? "Allocation within threshold after exclusions." : "Allocation within threshold."}
          </Notice>}
          {imported.assignments.conflictingUnits > 0 && <Notice type="error">{number(imported.assignments.conflictingUnits)} units assigned to both variants were excluded. Investigate conflicting assignments before interpreting results.</Notice>}
          <p>{number(result.total)} unique assignments analyzed · Repeated rows ignored: {number(imported.assignments.duplicateRows)}</p>
          <AllocationBar label="Expected allocation" shareA={expectedA} />
          {result.total > 0 && <AllocationBar label="Observed allocation" shareA={100 * imported.assignments.counts.A / result.total} />}
          <div className="table-scroll"><table><caption>Assignment counts by variant</caption>
            <thead><tr><th scope="col">Variant</th><th scope="col">Observed</th><th scope="col">Expected</th></tr></thead>
            <tbody>{(["A", "B"] as const).map((variant) =>
              <tr key={variant}><th scope="row">{variant}</th><td>{number(imported.assignments.counts[variant])}</td>
                <td>{decimal.format(result.expected[variant])}</td></tr>)}</tbody>
          </table></div>
          {result.chiSquared !== null && <p>χ² = {decimal.format(result.chiSquared)} · Critical value {sampleRatioThreshold.toFixed(3)}</p>}
        </> : <p>Import assignments or load a synthetic example, then set the expected A/B allocation.</p>}
      </div>
      <div className="panel-foot"><p>Pearson’s chi-square goodness-of-fit test uses a 1% significance threshold, one degree of freedom, and at least {minimumExpected} expected assignments per variant. Use independent experimental units and a split chosen before reviewing results.</p></div>
    </section>
  </>;
}

function AllocationBar({ label, shareA }: { label: string; shareA: number }) {
  return <div className="integrity-bar">
    <strong>{label}</strong>
    <div className="integrity-track" aria-hidden="true" style={{ "--share-a": `${shareA}%` } as CSSProperties}><span /></div>
    <span>A: {percent(shareA)} · B: {percent(100 - shareA)}</span>
  </div>;
}
