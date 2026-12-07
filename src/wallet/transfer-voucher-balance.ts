import type { ScannedNote } from './scan-cursor';
import { codedError } from './node-transaction-shared';

function scannedVoucherCredits(note: ScannedNote): bigint {
  const credits = String(note.credits ?? '0');
  if (!/^(0|[1-9][0-9]*)$/.test(credits)) {
    throw codedError('TRANSFER_NOTES_CHANGED', 'a scanned voucher count is malformed');
  }
  return BigInt(credits);
}

export function maxSingleNoteCredits(notes: readonly ScannedNote[]): number {
  let maximum = 0n;
  for (const note of notes) {
    const credits = String(note.credits ?? '0');
    if (credits.length > 20) {
      throw codedError('TRANSFER_NOTES_CHANGED', 'a scanned voucher count is malformed');
    }
    const count = scannedVoucherCredits(note);
    if (count > maximum) maximum = count;
  }
  if (maximum > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw codedError('TRANSFER_NOTES_CHANGED', 'the scanned voucher count exceeds the browser limit');
  }
  return Number(maximum);
}

// The vouchers the selected input notes carry: a relayed TRANSFER can spend only these.
export function inputVoucherCredits(inputs: readonly { note: ScannedNote }[]): bigint {
  return inputs.reduce((total, input) => total + scannedVoucherCredits(input.note), 0n);
}

export function availableTransferVouchers(notes: readonly ScannedNote[]): bigint {
  return notes
    .filter((note) => note.spent === false)
    .reduce((total, note) => total + scannedVoucherCredits(note), 0n);
}

export function requireTransferVouchers(availableCount: bigint, requiredCount: bigint): void {
  if (availableCount < 0n || requiredCount <= 0n) {
    throw Object.assign(new RangeError('voucher counts must be nonnegative and the requirement positive'), {
      code: 'TRANSFER_VOUCHERS_INSUFFICIENT',
    });
  }
  if (availableCount < requiredCount) {
    throw Object.assign(new Error('full privacy requires more available vouchers'), {
      code: 'TRANSFER_VOUCHERS_INSUFFICIENT',
    });
  }
}
