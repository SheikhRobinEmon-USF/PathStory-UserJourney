export function decimalHundredths(value: string, maximum: number): number | null {
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const [whole, fraction = ""] = value.trim().split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return amount <= maximum ? amount : null;
}

export function revenueScenario(entered: number, reached: number, completed: number, finalStage: boolean, upliftBasisPoints: number, valueCents: number) {
  if (![entered, reached, completed, upliftBasisPoints, valueCents].every(Number.isSafeInteger) ||
      entered <= 0 || reached < 0 || completed < 0 || completed > reached || reached > entered ||
      upliftBasisPoints < 0 || upliftBasisPoints > 10_000 || valueCents < 0 ||
      (reached === 0 && !finalStage)) return null;

  const scale = 10_000n;
  const room = BigInt(entered - reached) * scale;
  const requested = BigInt(entered) * BigInt(upliftBasisPoints);
  const lift = requested > room ? room : requested;
  const downstreamTotal = finalStage ? 1n : BigInt(reached);
  const downstreamCompleted = finalStage ? 1n : BigInt(completed);
  const numerator = lift * downstreamCompleted;
  const denominator = scale * downstreamTotal;

  return {
    capped: requested > room,
    additionalStage: Number(lift) / Number(scale),
    additionalFinal: Number(numerator) / Number(denominator),
    downstreamRate: Number(downstreamCompleted) / Number(downstreamTotal),
    baselineRevenueCents: BigInt(completed) * BigInt(valueCents),
    additionalRevenueCents: (numerator * BigInt(valueCents) + denominator / 2n) / denominator,
  };
}
