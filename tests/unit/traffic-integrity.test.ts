import { expect, it } from "vitest";
import { assignmentExamples, checkAllocation, exampleAssignments, readAssignments } from "../../apps/web/src/traffic-integrity";

it.each(assignmentExamples)("checks the seeded allocation $name", (example) => {
  const { counts, duplicateRows, conflictingUnits } = exampleAssignments(example);
  expect(counts).toEqual({ A: example.A, B: example.B });
  expect(duplicateRows + conflictingUnits).toBe(0);
  expect(checkAllocation(counts, example.expectedA).status).toBe(
    example.name.startsWith("Balanced") ? "within-threshold" : "mismatch",
  );
});

it("reconciles the research example to expected counts and chi-square", () => {
  expect(checkAllocation({ A: 6500, B: 3500 }, 50)).toEqual({
    total: 10000, expected: { A: 5000, B: 5000 }, chiSquared: 900, status: "mismatch",
  });
  expect(checkAllocation({ A: 90, B: 10 }, 99)).toMatchObject({ status: "insufficient", chiSquared: null });
  expect(checkAllocation({ A: 0, B: 0 }, 50)).toMatchObject({ status: "insufficient" });
});

it("deduplicates units and excludes conflicting assignments", () => {
  expect(readAssignments("\uFEFFunit_id,variant\r\na,A\r\na,A\r\nb,B\r\nc,A\r\nc,B\r\nc,A\r\n")).toEqual({
    counts: { A: 1, B: 1 }, duplicateRows: 2, conflictingUnits: 1,
  });
});

it("rejects malformed and empty imports", () => {
  expect(() => readAssignments("unit_id,variant\nalpha,C")).toThrow("CSV line 2");
  expect(() => readAssignments("unit_id,variant")).toThrow("assignment row");
  expect(() => readAssignments("participant,variation\nalpha,A")).toThrow("CSV header");
  expect(() => readAssignments("unit_id,variant\nalpha,A,unexpected")).toThrow("CSV line 2");
});
