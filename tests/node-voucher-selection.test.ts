import { describe, expect, it } from 'vitest';
import { selectVoucherNotes } from '../src/wallet/node-voucher-selection';

const note = (commitment: string, credits: string, valueAtomic = '0') => ({
  commitment, credits, valueAtomic, spent: false as const,
});

describe('live voucher note selection', () => {
  // Which notes may be spent is decided before (readSpendableWalletNotes, available-notes.ts), the same for both.
  it('takes a refund note among the spendable notes like any other note', () => {
    const refund = { ...note('f', '4'), refund: true };
    expect(selectVoucherNotes([refund, note('a', '1')], 4n)).toEqual({ step: 'SPEND', inputs: [refund],
      stepsAfterThis: 0 });
  });

  it('selects a zero-value voucher note and preserves ZSAT in mixed notes', () => {
    expect(selectVoucherNotes([note('a', '3')], 2n)).toEqual({
      step: 'SPEND', inputs: [note('a', '3')], stepsAfterThis: 0,
    });
    expect(selectVoucherNotes([note('a', '3', '100')], 2n).inputs).toEqual([note('a', '3', '100')]);
    const numericCredits = { ...note('b', '5'), credits: 5 };
    expect(selectVoucherNotes([numericCredits], 1n).inputs).toEqual([numericCredits]);
  });

  it('selects two notes at the exact boundary and merges when three are needed', () => {
    expect(selectVoucherNotes([note('a', '2'), note('b', '3')], 5n)).toEqual({
      step: 'SPEND', inputs: [note('b', '3'), note('a', '2')], stepsAfterThis: 0,
    });
    expect(selectVoucherNotes([note('a', '2'), note('b', '3'), note('c', '4')], 8n)).toEqual({
      step: 'MERGE', inputs: [note('c', '4'), note('b', '3')], stepsAfterThis: 1,
    });
  });

  it('rejects insufficient, malformed and duplicate notes', () => {
    expect(() => selectVoucherNotes([note('a', '2')], 3n)).toThrowError(/insufficient/i);
    expect(() => selectVoucherNotes([note('a', '2'), note('a', '2')], 3n)).toThrowError(/insufficient/i);
    expect(() => selectVoucherNotes([note('a', '02')], 1n)).toThrowError(/malformed/i);
    expect(() => selectVoucherNotes([note('a', '2')], 0n)).toThrowError(/positive/i);
  });

  it('accepts the browser credit limit and rejects the next integer', () => {
    expect(selectVoucherNotes([note('a', '9007199254740991')], 1n).inputs[0].credits)
      .toBe('9007199254740991');
    expect(() => selectVoucherNotes([note('a', '9007199254740992')], 1n))
      .toThrowError(expect.objectContaining({ code: 'TRANSFER_NOTES_CHANGED' }));
  });
});
