import { ATOMIC_PER_ZSAT } from 'zerosats-validator/consensus/params';

const DECIMAL_PLACES = ATOMIC_PER_ZSAT.toString().length - 1;

export function parseStakeAmountAtomic(value: string): bigint | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match || (match[2]?.length ?? 0) > DECIMAL_PLACES) return null;
  const fraction = (match[2] ?? '').padEnd(DECIMAL_PLACES, '0');
  const amountAtomic = BigInt(match[1]) * ATOMIC_PER_ZSAT + BigInt(fraction);
  return amountAtomic > 0n ? amountAtomic : null;
}

export type StakeAmountError = 'invalid' | 'belowMinimum' | 'exceedsBalance' | 'balanceUnavailable'
  | 'minimumUnknown' | 'minimumLoading';

// `minimumAtomic` is the rule version's minimum stake: undefined while it is read, null when it is unknown. Either
// blocks the STAKE; only an unknown minimum is reported to the user.
export function stakeAmountError(
  value: string,
  availableAtomic: bigint | undefined,
  minimumAtomic: bigint | null | undefined,
): StakeAmountError | null {
  if (minimumAtomic === undefined) return 'minimumLoading';
  if (minimumAtomic === null) return 'minimumUnknown';
  const amountAtomic = parseStakeAmountAtomic(value);
  if (amountAtomic === null) return 'invalid';
  if (amountAtomic < minimumAtomic) return 'belowMinimum';
  if (availableAtomic === undefined) return 'balanceUnavailable';
  if (amountAtomic > availableAtomic) return 'exceedsBalance';
  return null;
}

// Errors that keep the STAKE button disabled without a message: the balance or the minimum is still being read.
export function isQuietStakeAmountError(error: StakeAmountError | null): boolean {
  return error === 'balanceUnavailable' || error === 'minimumLoading';
}
