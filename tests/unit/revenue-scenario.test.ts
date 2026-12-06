import { expect, it } from "vitest";
import { decimalHundredths, revenueScenario } from "../../apps/web/src/revenue-scenario";

it("reconciles intermediate uplift with final conversions and rounds revenue once", () => {
  expect(revenueScenario(461, 319, 136, false, 100, 5000)).toMatchObject({
    additionalStage: 4.61,
    baselineRevenueCents: 680000n,
    additionalRevenueCents: 9827n,
    capped: false,
  });
});

it("caps uplift at the remaining population and handles zero and unavailable inputs", () => {
  expect(revenueScenario(100, 99, 99, true, 500, 5000)).toMatchObject({
    capped: true, additionalFinal: 1, additionalRevenueCents: 5000n,
  });
  expect(revenueScenario(100, 80, 20, false, 0, 5000)?.additionalRevenueCents).toBe(0n);
  expect(revenueScenario(100, 0, 0, false, 500, 5000)).toBeNull();
  expect(revenueScenario(100, 0, 0, true, 500, 5000)?.additionalRevenueCents).toBe(25000n);
  expect(decimalHundredths("33.34", 10_000)).toBe(3334);
  expect(decimalHundredths("100.01", 10_000)).toBeNull();
  expect(decimalHundredths("1.234", 10_000)).toBeNull();
});
