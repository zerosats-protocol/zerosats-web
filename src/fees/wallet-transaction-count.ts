import type { TransactionSummary } from '../api/types';

// A CANCEL batch is one transaction per listing (node-market-transactions.ts nodeCancel).
export function cancelTransactionCount(selectedLots: ReadonlyArray<{ listingTxid: string }>): number {
  return Math.max(1, new Set(selectedLots.map((lot) => lot.listingTxid)).size);
}

// How many reveal transactions the confirmed action sends, each with its own P2A marker output. Referral identities
// are registered by one reveal each. Merges before a TRANSFER or STAKE are only known once the notes are selected, so
// they are not counted.
export function walletTransactionCount(summary: TransactionSummary): number {
  if (summary.kind === 'cancel') return cancelTransactionCount(summary.marketCancelLots ?? []);
  if (summary.kind === 'referrer-registration') return Math.max(1, summary.referrerRegistrationOwnerPks?.length ?? 1);
  return 1;
}
