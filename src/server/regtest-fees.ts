import type { ChildProcess } from 'node:child_process';

export type FeeRateResult = {
  feeRateSatPerVb: number;
  feeRateSource: 'regtest';
};

export async function estimateRegtestFeeRate(
  child: ChildProcess | null,
  rpc: (method: string, ...params: unknown[]) => Promise<unknown>,
): Promise<FeeRateResult | null> {
  if (!child) return null;
  try {
    const estimate = await rpc('estimatesmartfee', 2) as { feerate?: unknown } | null;
    const feeRateSatPerVb = btcPerKvBToSatPerVb(estimate?.feerate);
    if (feeRateSatPerVb !== null) return { feeRateSatPerVb, feeRateSource: 'regtest' };
  } catch (error) {
    console.warn('Bitcoin Core estimatesmartfee failed; using the regtest fallback rate.', error);
  }
  return { feeRateSatPerVb: 1, feeRateSource: 'regtest' };
}

function btcPerKvBToSatPerVb(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value));
  if (!match) return null;
  const fraction = match[2] ?? '';
  const scale = 10n ** BigInt(fraction.length);
  const btcPerKvBAtomic = BigInt(match[1]) * scale + BigInt(fraction || '0');
  const numerator = btcPerKvBAtomic * 100_000_000n;
  const denominator = scale * 1_000n;
  const roundedUp = (numerator + denominator - 1n) / denominator;
  if (roundedUp < 1n || roundedUp > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(roundedUp);
}
