// The one rule for which scanned notes this wallet can spend, shared by the balance it shows (summarizeScan) and every
// transaction that selects notes (spendableNotes): unspent on chain, owned by a key this wallet derives
// (note-spend-keys.ts), and, for a refund note, its commitment in the local note tree (refund-verification.ts).
// Signet 2026-11-28: the balance counted verified refunds while every spend left all refunds out, so a wallet showing
// 28,750 ZSAT could not list 5,000 (INSUFFICIENT_ZSAT).
import type { DerivedWallet } from './key-derivation';
import { createSpendKeyLookup } from './note-spend-keys';
import { verifyRefundCommitment, type RefundCheckContext, type RefundVerification } from './refund-verification';
import type { ScannedNote } from './scan-cursor';

export type AvailabilityChecks = {
  // Refund notes by commitment, checked against the local note tree.
  refundChecks: ReadonlyMap<string, RefundVerification>;
  // Owners of unspent notes whose spend key this wallet derives.
  keyedOwners: ReadonlySet<string>;
};

export function isAvailableNote(note: ScannedNote, checks: AvailabilityChecks): boolean {
  if (note.spent !== false) return false;
  if (typeof note.ownerPk !== 'string' || !checks.keyedOwners.has(note.ownerPk)) return false;
  return !note.refund || checks.refundChecks.get(note.commitment)?.status === 'verified';
}

// The checks isAvailableNote reads, for the unspent notes of one scan.
export async function availabilityChecks(
  notes: readonly ScannedNote[],
  wallet: Pick<DerivedWallet, 'seed' | 'ownerPk' | 'spendSecret' | 'viewPk'>,
  context: RefundCheckContext,
): Promise<AvailabilityChecks> {
  const refundChecks = new Map<string, RefundVerification>();
  const keyedOwners = new Set<string>();
  const keys = createSpendKeyLookup(wallet, notes);
  for (const note of notes) {
    if (note.spent !== false) continue;
    if (note.refund) refundChecks.set(note.commitment, await verifyRefundCommitment(note.commitment, context));
    if (typeof note.ownerPk === 'string' && !keyedOwners.has(note.ownerPk) && await keys.find(note) !== null) {
      keyedOwners.add(note.ownerPk);
    }
  }
  return { refundChecks, keyedOwners };
}
