import { describe, expect, it, vi } from 'vitest';
import { deriveRefundSpendSecretFromSeed } from 'zerosats-validator/market-key-derivation-browser';
import { noteTreeRoot } from './helpers/note-tree-root';
import { refundOwnerPk, testKeyWallet } from './helpers/test-key-wallet';

const ZSAT = 100_000_000n;
const scan = vi.hoisted(() => ({
  inputs: [] as Array<{ refundPublicKeys?: readonly string[]; spendKeys?: readonly { ownerPk: string;
    spendSecret: string }[] }>,
  notes: [] as Record<string, unknown>[],
}));
// The wallet used view key index 5, as recorded in this browser.
vi.mock('../src/wallet/view-key-indexes', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/view-key-indexes')>(),
  getUsedViewKeyIndexes: async () => [5],
  recordUsedViewKeyIndex: async () => [5],
}));
// The validator's scanner, standing in for a scan that recognizes notes of the keys it was given.
vi.mock('zerosats-validator/market-settlement-browser', async (importOriginal) => {
  const original = await importOriginal<typeof import('zerosats-validator/market-settlement-browser')>();
  return { ...original, scanNotesForViewKeys: async (input: (typeof scan.inputs)[number]) => {
    scan.inputs.push(input);
    const keyed = new Set(input.spendKeys?.map((key) => key.ownerPk));
    return { notes: scan.notes.map((note) => ({ ...note, spent: keyed.has(String(note.ownerPk)) ? false : 'unknown' })),
      listings: [], pendingEntitlements: [], spentNullifiers: [], claimedEntitlementIds: [],
      unrecognizedCommitmentCount: 0, nextMintKeyIndex: 0, warnings: [] };
  } };
});

const { advanceScanCursor, emptyScanCursor, summarizeScan } = await import('../src/wallet/node-wallet-scan');
const { availabilityChecks } = await import('../src/wallet/available-notes');
const { spendableNotes } = await import('../src/wallet/pending-note-spends');

describe('refund identities the scan gives the validator scanner (Fable review 2026-11-28, M2)', () => {
  it('reach 20 past the highest used index, so a release at 25 and a refund at 24 show and spend alike', async () => {
    const keys = await testKeyWallet(91);
    const wallet = { seedHex: keys.seed, ownerPk: keys.ownerPk, spendSecret: keys.spendSecret,
      viewSecretHex: keys.viewSecret, viewPk: keys.viewPk };
    const owner25 = await refundOwnerPk(keys, 25);
    const owner24 = await refundOwnerPk(keys, 24);
    scan.notes = [
      { commitment: '11', ownerPk: owner25, valueAtomic: String(100_000n * ZSAT), kind: 'UNSTAKE' },
      { commitment: '12', ownerPk: owner24, valueAtomic: String(20_000n * ZSAT), refund: true, viewKeyIndex: 24 },
    ];
    const block = { height: 0, hash: 'aa'.repeat(32), stateRoot: 's', firstLeafIndex: 0, leafCount: 0, leaves: [],
      noteRoot: await noteTreeRoot([]), payloads: [], nullifiers: [], mints: [], claims: [] };
    const source = { notesScan: async () => ({ height: 0, fromHeight: 0, nextHeight: null, blocks: [block] }) };
    const cursor = await advanceScanCursor({ cursor: emptyScanCursor(), wallet, network: 'regtest',
      source: source as never });

    // The first window knows index 5 used: identities 1-25. The refund found at 24 is then recorded as used and the
    // blocks are scanned again with 1-44 (view-key-scanner.ts), as for change notes.
    const input = scan.inputs[0];
    expect(input.refundPublicKeys).toHaveLength(25);
    expect(scan.inputs[scan.inputs.length - 1].refundPublicKeys).toHaveLength(44);
    expect(input.refundPublicKeys).toContain(owner25);
    expect(input.refundPublicKeys).not.toContain(await refundOwnerPk(keys, 26));
    const secret25 = (await deriveRefundSpendSecretFromSeed({ seedHex: keys.seed, keyIndex: 25 })).refundSpendSecret;
    expect(input.spendKeys).toContainEqual({ ownerPk: owner25, spendSecret: secret25 });

    const inTree = { agreeingNodes: 2, nodesDisagree: false, notePath: async () => [] };
    const checks = await availabilityChecks(cursor.notes, { ...keys }, inTree);
    const balance = summarizeScan(cursor.notes, [], checks);
    const spendable = spendableNotes(cursor.notes, new Set(balance.availableCommitments));
    expect(balance.availableAtomic / ZSAT).toBe(120_000n);
    expect(spendable.map((note) => note.commitment)).toEqual(['11', '12']);
  });
});
