export const sampleRatioThreshold = 6.634896601;
export const minimumExpected = 5;
export const maxAssignmentFileBytes = 4 * 1024 * 1024;

type Variant = "A" | "B";

export type Assignments = {
  counts: Record<Variant, number>;
  duplicateRows: number;
  conflictingUnits: number;
};

export function readAssignments(csv: string): Assignments {
  const [header, ...rows] = csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  if (header?.trim() !== "unit_id,variant") throw new Error("Use the CSV header unit_id,variant.");
  const variants = new Map<string, number>();
  let duplicateRows = 0;
  for (const [index, row] of rows.entries()) {
    if (!row.trim()) continue;
    const [unit, variant, extra] = row.split(",").map((cell) => cell.trim());
    if (!unit || !/^[a-zA-Z0-9._-]{1,128}$/.test(unit) || (variant !== "A" && variant !== "B") || extra !== undefined) {
      throw new Error(`Invalid assignment on CSV line ${index + 2}. Use a pseudonymous unit ID and variant A or B.`);
    }
    const bit = variant === "A" ? 1 : 2;
    const seen = variants.get(unit) ?? 0;
    if (seen & bit) duplicateRows++;
    else variants.set(unit, seen | bit);
  }
  if (!variants.size) throw new Error("Add at least one assignment row.");
  const counts = { A: 0, B: 0 };
  let conflictingUnits = 0;
  for (const seen of variants.values()) {
    if (seen === 3) conflictingUnits++;
    else counts[seen === 1 ? "A" : "B"]++;
  }
  return { counts, duplicateRows, conflictingUnits };
}

export function checkAllocation(counts: Assignments["counts"], expectedA: number) {
  const total = counts.A + counts.B;
  const expected = { A: total * expectedA / 100, B: total * (100 - expectedA) / 100 };
  if (Math.min(expected.A, expected.B) < minimumExpected) {
    return { status: "insufficient", chiSquared: null, expected, total } as const;
  }
  const chiSquared = (counts.A - expected.A) ** 2 / expected.A + (counts.B - expected.B) ** 2 / expected.B;
  return { status: chiSquared >= sampleRatioThreshold ? "mismatch" : "within-threshold", chiSquared, expected, total } as const;
}

export const assignmentExamples = [
  { name: "Balanced 50/50", expectedA: 50, A: 5000, B: 5000 },
  { name: "Mismatch 65/35", expectedA: 50, A: 6500, B: 3500 },
  { name: "Balanced 80/20", expectedA: 80, A: 800, B: 200 },
  { name: "Mismatch against 80/20", expectedA: 80, A: 650, B: 350 },
] as const;

export function exampleAssignments(example: (typeof assignmentExamples)[number]) {
  const rows = (["A", "B"] as const).flatMap((variant) =>
    Array.from({ length: example[variant] }, (_, index) => [`demo-${variant}-${index}`, variant].join(",")));
  return readAssignments(["unit_id,variant", ...rows].join("\n"));
}
