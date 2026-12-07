import { describe, expect, it } from 'vitest';
import {
  availableTransferVouchers,
  maxSingleNoteCredits,
} from '../src/wallet/transfer-voucher-balance';
import type { ScannedNote } from '../src/wallet/scan-cursor';

const note = (credits: unknown, spent: boolean | 'unknown' = false): ScannedNote => ({
  commitment: 'test-note',
  credits,
  spent,
});

describe('transfer voucher balances', () => {
  it('totals unspent credits and selects the largest eligible note', () => {
    const notes = [note('2'), note('5'), note('7', true), note('9', 'unknown')];
    expect(availableTransferVouchers(notes)).toBe(7n);
    expect(maxSingleNoteCredits(notes.filter((entry) => entry.spent === false))).toBe(5);
  });

  it('accepts zero and the largest browser-safe credit count', () => {
    expect(availableTransferVouchers([note('0'), note('9007199254740991')])).toBe(9007199254740991n);
    expect(maxSingleNoteCredits([note('0'), note('9007199254740991')])).toBe(9007199254740991);
  });

  it('rejects noncanonical credit strings with a coded error', () => {
    for (const credits of ['01', '-1', '1.0', '1 ', '']) {
      expect(() => availableTransferVouchers([note(credits)]))
        .toThrowError(expect.objectContaining({ code: 'TRANSFER_NOTES_CHANGED' }));
      expect(() => maxSingleNoteCredits([note(credits)]))
        .toThrowError(expect.objectContaining({ code: 'TRANSFER_NOTES_CHANGED' }));
    }
  });

  it('rejects one credit above the browser-safe limit', () => {
    expect(() => maxSingleNoteCredits([note('9007199254740992')]))
      .toThrowError(expect.objectContaining({ code: 'TRANSFER_NOTES_CHANGED' }));
  });
});
