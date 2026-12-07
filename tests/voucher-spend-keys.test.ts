import { describe, expect, it, vi } from 'vitest';
import { deriveVoucherBuyOneTimeKeyFromSeed } from 'zerosats-validator/market-settlement-browser';
import { deriveVoucherSpendKeys, usedVoucherKeyIndexesFromScan } from '../src/wallet/voucher-spend-keys';
import { getUsedVoucherKeyIndexes, recordUsedVoucherKeyIndex } from '../src/wallet/view-key-indexes';
import { summarizeScan } from '../src/wallet/node-wallet-scan';
import { availabilityChecks } from '../src/wallet/available-notes';

// No refund notes in these scans: the tree path is never asked for.
const NO_REFUNDS = { agreeingNodes: 1, nodesDisagree: false, notePath: async () => Promise.reject(new Error('none')) };
import { resolveSelectedInputs } from '../src/wallet/node-transaction-shared';

// The unspent proof has its own tests (unspent-nullifiers, unspent-proof-spent-notes-only); here it holds.
vi.mock('../src/wallet/unspent-nullifiers', () => ({ requireUnspentNotes: async () => undefined }));

const seedHex = '24'.repeat(32);
const ownerPk = 'test-wallet-owner';

describe('voucher-buy spend keys', () => {
  it('finds a voucher with a seed-only restore and excludes it without its spend key', async () => {
    const voucherKey = await deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex: 19 });
    const spendKeys = await deriveVoucherSpendKeys(seedHex, 'regtest', ownerPk);
    const note = { commitment: 'voucher-note', ownerPk: voucherKey.buyerPk, credits: '7', spent: false as const };
    const scannedNote = spendKeys.some((key) => key.ownerPk === note.ownerPk)
      ? note : { ...note, spent: 'unknown' as const };
    const missingKeyNote = { ...note, spent: 'unknown' as const };

    expect(spendKeys).toHaveLength(20);
    const wallet = { seed: seedHex, ownerPk, spendSecret: 'identity-spend', viewPk: '' };
    const checks = await availabilityChecks([scannedNote], wallet, NO_REFUNDS);
    expect(summarizeScan([scannedNote], [], checks).voucherCount).toBe(7n);
    expect(summarizeScan([missingKeyNote], [], checks).voucherCount).toBe(0n);
  });

  it('scans twenty indexes beyond a recorded purchase', async () => {
    await recordUsedVoucherKeyIndex('signet', { ownerPk }, 22);
    const keys = await deriveVoucherSpendKeys(seedHex, 'signet', ownerPk);
    const lastKey = await deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex: 42 });
    expect(keys).toHaveLength(43);
    expect(keys[42]).toEqual({ ownerPk: lastKey.buyerPk, spendSecret: lastKey.buyerSpendSecret });
  });

  it('extends the seed restore window when a scanned note matches its last key', async () => {
    const first = await deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex: 19 });
    const later = await deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex: 38 });
    const keys = await deriveVoucherSpendKeys(seedHex, 'regtest', ownerPk, [
      { ownerPk: first.buyerPk }, { ownerPk: later.buyerPk },
    ]);
    expect(keys).toHaveLength(59);
    expect(keys[38]).toEqual({ ownerPk: later.buyerPk, spendSecret: later.buyerSpendSecret });
  });

  it('recovers the spend secret when a voucher note is selected', async () => {
    const voucherKey = await deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex: 3 });
    const note = { commitment: 'voucher-note', ownerPk: voucherKey.buyerPk, spent: false as const };
    const wallet = { seed: seedHex, ownerPk, spendSecret: 'identity-secret' };
    const selected = await resolveSelectedInputs([note], [note], wallet as Parameters<typeof resolveSelectedInputs>[2]);
    expect(selected).toEqual([{ note, spendSecret: voucherKey.buyerSpendSecret }]);
  });

  it('recovers a later voucher spend secret after an earlier note extends the gap', async () => {
    const first = await deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex: 19 });
    const later = await deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex: 38 });
    const notes = [
      { commitment: 'first-voucher', ownerPk: first.buyerPk, spent: false as const },
      { commitment: 'later-voucher', ownerPk: later.buyerPk, spent: false as const },
    ];
    const wallet = { seed: seedHex, ownerPk, spendSecret: 'identity-secret' };
    const selected = await resolveSelectedInputs([notes[1]], notes,
      wallet as Parameters<typeof resolveSelectedInputs>[2]);
    expect(selected).toEqual([{ note: notes[1], spendSecret: later.buyerSpendSecret }]);
  });

  it('uses an earlier spent note to recover a later available voucher', async () => {
    const first = await deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex: 19 });
    const later = await deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex: 38 });
    const spent = { commitment: 'spent-voucher', ownerPk: first.buyerPk, spent: true as const };
    const available = { commitment: 'available-voucher', ownerPk: later.buyerPk, spent: false as const };
    const wallet = { seed: seedHex, ownerPk, spendSecret: 'identity-secret' };
    const selected = await resolveSelectedInputs([available], [available],
      wallet as Parameters<typeof resolveSelectedInputs>[2], [spent, available]);
    expect(selected).toEqual([{ note: available, spendSecret: later.buyerSpendSecret }]);
  });
});

describe('voucher-buy key reuse after a restore', () => {
  it('counts scanned purchases as used when local storage has no record', async () => {
    const restoredOwner = 'restored-wallet-owner';
    const first = await deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex: 0 });
    const second = await deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex: 1 });
    expect(await getUsedVoucherKeyIndexes('regtest', { ownerPk: restoredOwner })).toEqual([]);

    const used = await usedVoucherKeyIndexesFromScan(seedHex, 'regtest', restoredOwner, [
      { ownerPk: first.buyerPk }, { ownerPk: second.buyerPk }, { ownerPk: 'someone-else' },
    ]);

    expect(used).toEqual([0, 1]);
    // Scanning does not write the local record; the purchase path records the indexes it uses.
    expect(await getUsedVoucherKeyIndexes('regtest', { ownerPk: restoredOwner })).toEqual([]);
  });

  it('keeps recorded indexes that no scanned note shows yet', async () => {
    const pendingOwner = 'pending-purchase-owner';
    await recordUsedVoucherKeyIndex('regtest', { ownerPk: pendingOwner }, 4);
    expect(await usedVoucherKeyIndexesFromScan(seedHex, 'regtest', pendingOwner, [])).toEqual([4]);
  });
});
