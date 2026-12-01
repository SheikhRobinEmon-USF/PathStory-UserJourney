import { describe, expect, it } from "vitest";
import { date, rangeLabel } from "../../apps/web/src/ui";

// The static export is rendered by Node and hydrated by the browser. Their ICU data space
// date ranges differently, so labels must use plain spaces to hydrate without a mismatch.
describe("date labels", () => {
  it("formats ranges with plain spaces only", () => {
    const label = rangeLabel({ start: "2026-11-01T00:00:00.000Z", end: "2026-11-15T00:00:00.000Z" });
    expect(label).toBe("Nov 1 – 14, 2026");
    expect(label).not.toMatch(/[  ]/);
  });

  it("formats times with plain spaces only", () => {
    const label = date("2026-11-18T16:27:01.000Z", { hour: "numeric", minute: "2-digit" });
    expect(label).not.toMatch(/[  ]/);
  });
});
