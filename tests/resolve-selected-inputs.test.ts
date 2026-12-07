import { describe, expect, it, vi } from 'vitest';

const voucherDerivation = vi.hoisted(() => vi.fn(async () => [
  { ownerPk: 'voucher-owner-a', spendSecret: 'secret-a' },
  { ownerPk: 'voucher-owner-b', spendSecret: 'secret-b' },
]));

vi.mock('../src/wallet/voucher-spend-keys', () => ({ deriveVoucherSpendKeys: voucherDerivation }));
// The secret is derived again from the key's index for the spend (note-spend-keys.ts); here index i gives secret-i.
vi.mock('../src/wallet/settlement-browser-loader', () => ({
  loadDeriveVoucherBuyOneTimeKeyFromSeed: async () => async ({ keyIndex }: { keyIndex: number }) => ({
    buyerSpendSecret: ['secret-a', 'secret-b'][keyIndex],
  }),
}));

import { resolveSelectedInputs } from '../src/wallet/node-transaction-shared';

// The unspent proof has its own tests (unspent-nullifiers, unspent-proof-spent-notes-only); here it holds.
vi.mock('../src/wallet/unspent-nullifiers', () => ({ requireUnspentNotes: async () => undefined }));

describe('selected voucher inputs', () => {
  it('derives the voucher key set once for concurrent selected notes', async () => {
    voucherDerivation.mockClear();
    const notes = [
      { commitment: 'note-a', ownerPk: 'voucher-owner-a', spent: false as const },
      { commitment: 'note-b', ownerPk: 'voucher-owner-b', spent: false as const },
    ];
    const result = await resolveSelectedInputs(notes, notes, {
      seed: '11'.repeat(32), ownerPk: 'wallet-owner', spendSecret: 'wallet-secret',
    } as Parameters<typeof resolveSelectedInputs>[2]);
    expect(result.map(({ spendSecret }) => spendSecret)).toEqual(['secret-a', 'secret-b']);
    expect(voucherDerivation).toHaveBeenCalledTimes(1);
  });
});
