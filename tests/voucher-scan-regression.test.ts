import { describe, expect, it, vi } from 'vitest';
import { noteTreeRoot } from './helpers/note-tree-root';
import { advanceScanCursor, emptyScanCursor, summarizeScan } from '../src/wallet/node-wallet-scan';
import { availabilityChecks } from '../src/wallet/available-notes';

// No refund notes in these scans: the tree path is never asked for.
const NO_REFUNDS = { agreeingNodes: 1, nodesDisagree: false, notePath: async () => Promise.reject(new Error('none')) };
const keyWallet = (seed: string) => ({ seed, ownerPk: 'identity-owner', spendSecret: 'identity-spend', viewPk: '' });

// A valid view public key (the X25519 base point, u = 9): the scan derives refund identities with it.
const X25519_BASE_POINT = `09${'00'.repeat(31)}`;

const scan = vi.hoisted(() => ({ voucherOwnerPk: '', laterOwnerPk: '', count: 0 }));

vi.mock('zerosats-validator/market-settlement-browser', async (importOriginal) => {
  const original = await importOriginal<typeof import('zerosats-validator/market-settlement-browser')>();
  return {
    ...original,
    scanNotesForViewKeys: async (input: Parameters<typeof original.scanNotesForViewKeys>[0]) => {
      const hasVoucherKey = input.spendKeys?.some((key) => key.ownerPk === scan.voucherOwnerPk) ?? false;
      scan.count += 1;
      const hasLaterKey = input.spendKeys?.some((key) => key.ownerPk === scan.laterOwnerPk) ?? false;
      return {
        notes: [{ commitment: 'voucher-note', ownerPk: scan.voucherOwnerPk,
          credits: '7', spent: hasVoucherKey ? false : 'unknown' as const },
        ...(scan.laterOwnerPk ? [{ commitment: 'later-voucher-note', ownerPk: scan.laterOwnerPk,
          credits: '9', spent: hasLaterKey ? false : 'unknown' as const }] : [])],
        listings: [],
        pendingEntitlements: [],
        spentNullifiers: [],
        claimedEntitlementIds: [],
        unrecognizedCommitmentCount: 0,
        nextMintKeyIndex: 0,
        warnings: [],
      };
    },
  };
});

describe('voucher-buy scan regression', () => {
  it('passes restored voucher spend keys to the scanner so the note counts as spendable', async () => {
    const seedHex = '25'.repeat(32);
    const validator = await import('zerosats-validator/market-settlement-browser');
    const voucherKey = await validator.deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex: 19 });
    scan.voucherOwnerPk = voucherKey.buyerPk;
    scan.laterOwnerPk = '';
    scan.count = 0;
    const root = await noteTreeRoot([]);
    const source = { notesScan: async () => ({ height: 0, fromHeight: 0, nextHeight: null, blocks: [{
      height: 0, hash: 'block-0', stateRoot: 'state', firstLeafIndex: 0, leafCount: 0,
      leaves: [], noteRoot: root, payloads: [], nullifiers: [], mints: [], claims: [],
    }] }) };
    const cursor = await advanceScanCursor({
      cursor: emptyScanCursor(),
      wallet: { seedHex, ownerPk: 'identity-owner', spendSecret: 'identity-spend', viewSecretHex: '11'.repeat(32),
        viewPk: X25519_BASE_POINT },
      network: 'regtest',
      source,
    });
    expect(scan.count).toBe(2);
    expect(cursor.notes[0].spent).toBe(false);
    const checks = await availabilityChecks(cursor.notes, keyWallet(seedHex), NO_REFUNDS);
    expect(summarizeScan(cursor.notes, [], checks).voucherCount).toBe(7n);
    expect(summarizeScan([{ ...cursor.notes[0], spent: 'unknown' }], [], checks).voucherCount).toBe(0n);
  });

  it('rescans voucher notes after a matching key extends the restore window', async () => {
    const seedHex = '26'.repeat(32);
    const validator = await import('zerosats-validator/market-settlement-browser');
    scan.voucherOwnerPk = (await validator.deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex: 19 })).buyerPk;
    scan.laterOwnerPk = (await validator.deriveVoucherBuyOneTimeKeyFromSeed({ seedHex, keyIndex: 38 })).buyerPk;
    scan.count = 0;
    const root = await noteTreeRoot([]);
    const source = { notesScan: async () => ({ height: 0, fromHeight: 0, nextHeight: null, blocks: [{
      height: 0, hash: 'block-0', stateRoot: 'state', firstLeafIndex: 0, leafCount: 0,
      leaves: [], noteRoot: root, payloads: [], nullifiers: [], mints: [], claims: [],
    }] }) };
    const cursor = await advanceScanCursor({
      cursor: emptyScanCursor(),
      wallet: { seedHex, ownerPk: 'identity-owner', spendSecret: 'identity-spend', viewSecretHex: '11'.repeat(32),
        viewPk: X25519_BASE_POINT },
      network: 'regtest',
      source,
    });
    expect(scan.count).toBe(2);
    expect(cursor.notes.map((note) => note.spent)).toEqual([false, false]);
    const checks = await availabilityChecks(cursor.notes, keyWallet(seedHex), NO_REFUNDS);
    expect(summarizeScan(cursor.notes, [], checks).voucherCount).toBe(16n);
  });
});
