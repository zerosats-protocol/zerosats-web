import type { ScannedNote } from './scan-cursor';
import { codedError } from './node-transaction-shared';

type VoucherPlan = {
  step: 'SPEND' | 'MERGE';
  inputs: ScannedNote[];
  stepsAfterThis: number;
};

function voucherCredits(note: ScannedNote): bigint {
  const value = String(note.credits ?? '0');
  if (!/^(0|[1-9][0-9]{0,19})$/.test(value)) {
    throw codedError('TRANSFER_NOTES_CHANGED', 'a scanned voucher count is malformed');
  }
  const credits = BigInt(value);
  if (credits > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw codedError('TRANSFER_NOTES_CHANGED', 'a scanned voucher count exceeds the browser limit');
  }
  return credits;
}

// Voucher-only notes have zero ZSAT value, so the validator's amount-based selectNotes cannot plan this spend.
// Selection here is wallet policy; the validator still proves and checks credit conservation and note kind.
// `notes` are the spendable notes (readSpendableWalletNotes): which notes may be spent is decided there, by the rule
// the balance follows (available-notes.ts), so a verified refund that carries vouchers counts here as in the balance.
export function selectVoucherNotes(notes: readonly ScannedNote[], creditsNeeded: bigint): VoucherPlan {
  if (creditsNeeded <= 0n || creditsNeeded > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw codedError('TRANSFER_AMOUNT_INVALID', 'voucher count must be positive and within the browser limit');
  }
  const seen = new Set<string>();
  const usable = notes.filter((note) => {
    if (note.spent !== false) return false;
    if (typeof note.commitment !== 'string' || !/^[0-9a-f]{1,80}$/i.test(note.commitment)) {
      throw codedError('TRANSFER_NOTES_CHANGED', 'a scanned commitment is malformed');
    }
    if (seen.has(note.commitment)) return false;
    seen.add(note.commitment);
    return voucherCredits(note) > 0n;
  }).sort((left, right) => {
    const difference = voucherCredits(right) - voucherCredits(left);
    if (difference !== 0n) return difference > 0n ? 1 : -1;
    return left.commitment < right.commitment ? -1 : left.commitment > right.commitment ? 1 : 0;
  });
  const total = usable.reduce((sum, note) => sum + voucherCredits(note), 0n);
  if (total < creditsNeeded) {
    throw codedError('TRANSFER_VOUCHERS_INSUFFICIENT', 'insufficient spendable vouchers');
  }
  const single = [...usable].reverse().find((note) => voucherCredits(note) >= creditsNeeded);
  if (single) return { step: 'SPEND', inputs: [single], stepsAfterThis: 0 };
  if (voucherCredits(usable[0]) + voucherCredits(usable[1]) >= creditsNeeded) {
    return { step: 'SPEND', inputs: usable.slice(0, 2), stepsAfterThis: 0 };
  }
  let covered = voucherCredits(usable[0]) + voucherCredits(usable[1]);
  let merges = 0;
  for (let index = 2; covered < creditsNeeded; index += 1) {
    covered += voucherCredits(usable[index]);
    merges += 1;
  }
  return { step: 'MERGE', inputs: usable.slice(0, 2), stepsAfterThis: merges };
}
