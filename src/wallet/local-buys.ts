// This page's own BUY transactions that the wallet scan has not seen yet, kept in memory only (no keys, nothing
// stored), so the history can show a pending buy with the amounts quoted when it was signed. A page reload forgets
// them; the scanned notes are the record once the BUY confirms.
import type { TransactionSummary } from '../api/types';
import type { PendingHistoryEntry } from './wallet-history';

const pendingBuysByOwner = new Map<string, PendingHistoryEntry[]>();

// The pending history row for a BUY summary, or null when the summary lacks the quoted lots and amount.
export function pendingBuyFromSummary(summary: TransactionSummary, txid: string): PendingHistoryEntry | null {
  const lotCount = summary.marketLotIds?.length ?? 0;
  if (summary.kind !== 'buy' || lotCount === 0 || summary.marketAmountAtomic === undefined) return null;
  return {
    kind: 'buy',
    txid,
    lotCount,
    amountAtomic: summary.marketAmountAtomic,
    ...(summary.marketPriceSatsPerZsat === undefined ? {} : { unitPriceSats: summary.marketPriceSatsPerZsat }),
    ...(summary.marketGrossSats === undefined ? {} : { sats: summary.marketGrossSats }),
  };
}

export function rememberLocalBuy(ownerPk: string, entry: PendingHistoryEntry): void {
  const others = (pendingBuysByOwner.get(ownerPk) ?? []).filter((existing) => existing.txid !== entry.txid);
  pendingBuysByOwner.set(ownerPk, [entry, ...others]);
}

export function readLocalBuys(ownerPk: string): PendingHistoryEntry[] {
  return [...pendingBuysByOwner.get(ownerPk) ?? []];
}

// Drops the buys the scan now holds (confirmed) and any that failed after reaching the mempool.
export function forgetLocalBuys(txids: ReadonlySet<string>): void {
  for (const [ownerPk, entries] of pendingBuysByOwner) {
    const kept = entries.filter((entry) => !txids.has(entry.txid));
    if (kept.length === 0) pendingBuysByOwner.delete(ownerPk);
    else pendingBuysByOwner.set(ownerPk, kept);
  }
}
