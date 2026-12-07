import { describe, expect, it, vi } from 'vitest';
import {
  deriveBuyerOneTimeKeyFromSeed, deriveVoucherBuyOneTimeKeyFromSeed,
} from 'zerosats-validator/market-settlement-browser';
import { refundOwnerPk, testKeyWallet } from './helpers/test-key-wallet';

vi.mock('../src/wallet/view-key-indexes', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/view-key-indexes')>(),
  getUsedViewKeyIndexes: async () => [],
}));

const { availabilityChecks } = await import('../src/wallet/available-notes');
const { summarizeScan } = await import('../src/wallet/node-wallet-scan');
const { spendableNotes } = await import('../src/wallet/pending-note-spends');

const ZSAT = 100_000_000n;
type Note = { commitment: string; ownerPk: string; valueAtomic: string; credits?: string;
  spent: boolean | 'unknown'; refund?: boolean; viewKeyIndex?: number; spendKeyIndex?: string; kind?: string };

// One note of every kind a wallet holds, with owners derived from the seed as the scanner would see them.
async function walletNotes(fill: number) {
  const wallet = await testKeyWallet(fill);
  const buyer = await deriveBuyerOneTimeKeyFromSeed({ seedHex: wallet.seed, keyIndex: '77' });
  const voucher = await deriveVoucherBuyOneTimeKeyFromSeed({ seedHex: wallet.seed, keyIndex: 0 });
  const note = (commitment: string, ownerPk: string, zsat: bigint, extra: Partial<Note> = {}): Note =>
    ({ commitment, ownerPk, valueAtomic: String(zsat * ZSAT), spent: false, ...extra });
  const notes: Note[] = [
    note('transfer', wallet.ownerPk, 100n),
    note('list-change', wallet.ownerPk, 50n),
    note('buy', String(buyer.buyerPk), 30n, { spendKeyIndex: '77', kind: 'BUY' }),
    note('claim-change', String(buyer.buyerPk), 20n, { spendKeyIndex: '77' }),
    note('voucher', String(voucher.buyerPk), 0n, { credits: '5' }),
    note('refund-in-tree', await refundOwnerPk(wallet, 3), 40n, { refund: true, viewKeyIndex: 3 }),
    note('refund-not-in-tree', await refundOwnerPk(wallet, 4), 70n, { refund: true, viewKeyIndex: 4 }),
    note('unstake', await refundOwnerPk(wallet, 6), 60n, { kind: 'UNSTAKE' }),
    note('no-key', '12345', 80n),
    note('spent', wallet.ownerPk, 90n, { spent: true }),
    note('unknown', wallet.ownerPk, 10n, { spent: 'unknown' }),
  ];
  return { wallet, notes };
}

const inTree = new Set(['refund-in-tree']);
const context = (agreeingNodes: number, nodesDisagree: boolean) => ({
  agreeingNodes,
  nodesDisagree,
  notePath: async (commitment: string) => (inTree.has(commitment) ? [] : Promise.reject(new Error('not in tree'))),
});
const total = (notes: readonly Record<string, unknown>[]) =>
  notes.reduce((sum, note) => sum + BigInt(String(note.valueAtomic)), 0n) / ZSAT;

describe('the balance shows exactly what a spend may use', () => {
  it('for every note kind with two agreeing nodes: 300 ZSAT shown, the same 300 ZSAT spendable', async () => {
    const { wallet, notes } = await walletNotes(81);
    const checks = await availabilityChecks(notes, wallet, context(2, false));
    const balance = summarizeScan(notes, [], checks);
    const spendable = spendableNotes(notes, new Set(balance.availableCommitments));
    expect(balance.availableAtomic / ZSAT).toBe(300n);
    expect(total(spendable)).toBe(300n);
    expect(spendable.map((entry) => entry.commitment)).toEqual(
      ['transfer', 'list-change', 'buy', 'claim-change', 'voucher', 'refund-in-tree', 'unstake']);
    expect(balance.voucherCount).toBe(5n);
    expect(balance.pendingRefundAtomic / ZSAT).toBe(70n);
    expect(balance.singleNodeRefundAtomic).toBe(0n);
  });

  it('with one node: the refund it placed in the tree is spendable and shown as one-node verified', async () => {
    const { wallet, notes } = await walletNotes(82);
    const checks = await availabilityChecks(notes, wallet, context(1, false));
    const balance = summarizeScan(notes, [], checks);
    expect(balance.availableAtomic / ZSAT).toBe(300n);
    expect(total(spendableNotes(notes, new Set(balance.availableCommitments)))).toBe(300n);
    expect(balance.singleNodeRefundAtomic / ZSAT).toBe(40n);
  });

  it('while the nodes disagree: no refund is shown or spendable, the rest still matches', async () => {
    const { wallet, notes } = await walletNotes(83);
    const checks = await availabilityChecks(notes, wallet, context(2, true));
    const balance = summarizeScan(notes, [], checks);
    expect(balance.availableAtomic / ZSAT).toBe(260n);
    expect(total(spendableNotes(notes, new Set(balance.availableCommitments)))).toBe(260n);
    expect(balance.pendingRefundAtomic / ZSAT).toBe(110n);
    expect(balance.refundDisputed).toBe(true);
  });
});
