import { describe, expect, it } from 'vitest';
import { isRelayQuoteId, isTxid } from '../src/api/relay-identifiers';
import { inputVoucherCredits } from '../src/wallet/transfer-voucher-balance';
import type { ScannedNote } from '../src/wallet/scan-cursor';

const note = (credits?: string) => ({ note: { commitment: 'c', spent: false, ...(credits ? { credits } : {}) } as
  ScannedNote });

describe('relay identifiers', () => {
  it('accepts the node quote id and txid formats and nothing else', () => {
    expect(isRelayQuoteId('quote_ABC-123')).toBe(true);
    expect(isRelayQuoteId('a'.repeat(129))).toBe(false);
    expect(isRelayQuoteId('quote id')).toBe(false);
    expect(isRelayQuoteId(7)).toBe(false);
    expect(isTxid('ab'.repeat(32))).toBe(true);
    expect(isTxid('AB'.repeat(32))).toBe(false);
    expect(isTxid('ab'.repeat(31))).toBe(false);
  });
});

describe('vouchers on the selected transfer inputs', () => {
  it('sums only the selected notes, so a quote needing more than they carry is caught before proving', () => {
    expect(inputVoucherCredits([note('1'), note()])).toBe(1n);
    expect(inputVoucherCredits([note('2'), note('3')])).toBe(5n);
    expect(() => inputVoucherCredits([note('1.5')])).toThrow(expect.objectContaining({ code: 'TRANSFER_NOTES_CHANGED' }));
  });
});
