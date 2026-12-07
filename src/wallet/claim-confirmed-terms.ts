import type { TransactionSummary } from '../api/types';
import { codedError } from './node-transaction-shared';

export const CLAIM_TERMS_CHANGED = 'CLAIM_TERMS_CHANGED';

// Audit after C1 (Fable review 2026-11-25): the CLAIM confirmation shows the ZSAT of the wallet scan's records, which
// the first agreeing node served; the builder claims the entitlement values of the agreed status view. The prepared
// CLAIM must claim exactly the confirmed amount; otherwise nothing is signed.
export function requireConfirmedClaimAmount(summary: TransactionSummary, preparedValueAtomic: unknown): void {
  const confirmed = summary.claimAmountAtomic;
  const prepared = typeof preparedValueAtomic === 'string' && /^(0|[1-9][0-9]*)$/.test(preparedValueAtomic)
    ? BigInt(preparedValueAtomic)
    : typeof preparedValueAtomic === 'bigint' ? preparedValueAtomic : null;
  if (confirmed === undefined || prepared === null || prepared !== confirmed) {
    throw codedError(CLAIM_TERMS_CHANGED,
      `the CLAIM would claim ${String(preparedValueAtomic)} atomic, confirmed ${String(confirmed)}`);
  }
}
