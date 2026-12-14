// The fee rate a transaction is built with: taken from every agreeing node and compared before
// anything is signed, so one node cannot set it alone.

// Estimates, not measured: how far honest nodes' rates really differ has not been recorded yet. A refusal needs both
// the factor and the difference, so small rates (2 and 4 sat/vB) never refuse.
// The highest rate is used, so a lying node can raise the fee by at most betweenNodes, and never past the wallet cap
// of 1,000 sat/vB that each node's answer is checked against first (node-response-validation.ts).
export const FEE_RATE_LIMITS = {
  betweenNodes: { factor: 2, satPerVb: 5 },
  afterConfirmation: { factor: 1.5, satPerVb: 2 },
} as const;

export type FeeRate = { feeRateSatPerVb: number; estimated: boolean };

// The two rates of the latest refusal, for its message: the pages keep only the error's code.
let refusedRates: Record<string, string> | undefined;

export function refusedFeeRateValues(): Record<string, string> | undefined {
  return refusedRates;
}

function refuse(code: string, message: string, rates: Record<string, string>): never {
  refusedRates = rates;
  throw Object.assign(new Error(message), { code });
}

function exceeds(high: number, low: number, limit: { factor: number; satPerVb: number }): boolean {
  return high > low * limit.factor && high - low > limit.satPerVb;
}

// A node whose bitcoind has no estimate yet reports the relay minimum (estimated false): its rate counts only while no
// node has an estimate.
function comparable(rates: readonly FeeRate[]): readonly FeeRate[] {
  const estimates = rates.filter((rate) => rate.estimated);
  return estimates.length > 0 ? estimates : rates;
}

// Too low a rate leaves a transaction waiting, so the highest is used.
export function highestFeeRate(rates: readonly FeeRate[]): FeeRate {
  return comparable(rates).reduce((high, rate) => (rate.feeRateSatPerVb > high.feeRateSatPerVb ? rate : high));
}

export function agreedFeeRate(rates: readonly FeeRate[]): FeeRate {
  const high = highestFeeRate(rates);
  const low = Math.min(...comparable(rates).map((rate) => rate.feeRateSatPerVb));
  if (exceeds(high.feeRateSatPerVb, low, FEE_RATE_LIMITS.betweenNodes)) {
    refuse('FEE_RATES_DISAGREE', `nodes report ${low} and ${high.feeRateSatPerVb} sat/vB`,
      { low: String(low), high: String(high.feeRateSatPerVb) });
  }
  return high;
}

// confirmed: the rate the confirmation's fee was worked out from; undefined when the user pays no network fee.
export function requireConfirmedFeeRate(confirmed: number | undefined, now: number): void {
  if (confirmed === undefined || !exceeds(now, confirmed, FEE_RATE_LIMITS.afterConfirmation)) return;
  refuse('NETWORK_FEE_CHANGED', `the fee rate is ${now} sat/vB, confirmed at ${confirmed}`,
    { shown: String(confirmed), now: String(now) });
}
