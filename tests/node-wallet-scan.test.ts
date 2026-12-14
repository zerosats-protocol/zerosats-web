import { createPrivateKey, createPublicKey } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { committedBlock, committedChain } from './helpers/committed-scan-blocks';
import { noteTreeRoot } from './helpers/note-tree-root';
import type { NoteScanBlock, NotesScanView } from '../src/api/node-client';
import {
  advanceScanCursor,
  carrySpendKeyIndexes,
  emptyScanCursor,
  readScanBlocks,
  recoverBuyerSpendKeys,
  summarizeScan,
} from '../src/wallet/node-wallet-scan';
import { withoutSecrets } from '../src/wallet/scan-cursor';
import type { RefundVerification } from '../src/wallet/refund-verification';
import { validateUnrecognizedCommitmentCount } from '../src/wallet/unrecognized-commitment-warning';
import { deduplicateSpendKeys, deriveMintSpendKeys } from '../src/wallet/mint-spend-keys';
import { validateNotes } from '../src/api/node-scan-validation';
import { deriveBuyBuyerKey } from '../src/wallet/node-market-transactions';

const REFUND = '111';
const TRANSFER_NOTE = '222';
const OWNER = '9001';
// What isAvailableNote reads (available-notes.ts): refund checks, and the owners whose key the wallet derives.
const checksOf = (refundChecks: Map<string, RefundVerification> = new Map(), owners: string[] = [OWNER]) =>
  ({ refundChecks, keyedOwners: new Set(owners) });

describe('nodes-mode balance summary', () => {
  it('includes the latest unrecognized commitment count in the wallet balance', () => {
    expect(summarizeScan([], [], checksOf(), 2).unrecognizedCommitmentCount).toBe(2);
    expect(summarizeScan([], [], checksOf(), 0).unrecognizedCommitmentCount).toBe(0);
  });

  it('rejects negative and non-integer unrecognized commitment counts from a node scan', () => {
    expect(validateUnrecognizedCommitmentCount(0)).toBe(0);
    expect(validateUnrecognizedCommitmentCount(2)).toBe(2);
    expect(() => validateUnrecognizedCommitmentCount(-1)).toThrow('invalid unrecognized commitment count');
    expect(() => validateUnrecognizedCommitmentCount(1.5)).toThrow('invalid unrecognized commitment count');
  });

  const notes = [
    { commitment: TRANSFER_NOTE, ownerPk: OWNER, valueAtomic: '700000000', credits: '3', spent: false as const },
    { commitment: '333', ownerPk: OWNER, valueAtomic: '500000000', credits: '1', spent: true as const },
    { commitment: '444', ownerPk: OWNER, valueAtomic: '900000000', credits: '0', spent: 'unknown' as const },
    { commitment: REFUND, ownerPk: OWNER, value: '200000000', credits: '0', spent: false as const, refund: true },
  ];
  const pending = [
    { entitlementIds: ['7'], allocatedAtomic: '2000000000000' },
    { entitlementIds: ['8'], valueAtomic: '100000000', credits: '1' },
  ];

  it('counts only unspent notes and keeps an unverified refund out of the spendable balance', () => {
    expect(summarizeScan(notes, pending, checksOf())).toEqual({
      availableAtomic: 700_000_000n,
      availableCommitments: [TRANSFER_NOTE],
      pendingAtomic: 2_000_100_000_000n,
      voucherCount: 3n,
      pendingVoucherCount: 1n,
      pendingEntitlements: pending,
      pendingRefundAtomic: 200_000_000n,
      singleNodeRefundAtomic: 0n,
      refundDisputed: false,
      unrecognizedCommitmentCount: 0,
    });
  });

  it('counts pending mint vouchers using the validator mint constant and reward credits', async () => {
    const { VOUCHERS_PER_MINT } = await import('zerosats-validator/consensus');
    expect(VOUCHERS_PER_MINT).toBe(5);
    const mintEntitlement = { entitlementIds: ['mint'], buyerPk: 'buyer' };
    const twoMintEntitlements = [mintEntitlement, { ...mintEntitlement, entitlementIds: ['mint-2'] }];
    expect(summarizeScan([], [mintEntitlement], checksOf()).pendingVoucherCount)
      .toBe(5n);
    expect(summarizeScan([], twoMintEntitlements, checksOf()).pendingVoucherCount)
      .toBe(10n);
    expect(summarizeScan([], [], checksOf()).pendingVoucherCount).toBe(0n);
    expect(summarizeScan([], [{ entitlementIds: ['reward'], credits: '3' }], checksOf()).pendingVoucherCount)
      .toBe(3n);
  });

  it('adds a refund once two nodes confirm its tree root', () => {
    const checks = new Map([[REFUND, { status: 'verified' as const, confirmingNodes: 2 }]]);
    const summary = summarizeScan(notes, pending, checksOf(checks));
    expect(summary.availableAtomic).toBe(900_000_000n);
    expect(summary.pendingRefundAtomic).toBe(0n);
    expect(summary.singleNodeRefundAtomic).toBe(0n);
  });

  it('spends a refund the only node placed in its tree, and reports it as one-node verified', () => {
    const checks = new Map([[REFUND, { status: 'verified' as const, confirmingNodes: 1 }]]);
    const summary = summarizeScan(notes, pending, checksOf(checks));
    expect(summary.availableAtomic).toBe(900_000_000n);
    expect(summary.singleNodeRefundAtomic).toBe(200_000_000n);
  });

  it('leaves a note out of the balance when none of the wallet keys owns it', () => {
    const verified = new Map([[REFUND, { status: 'verified' as const, confirmingNodes: 2 }]]);
    expect(summarizeScan(notes, pending, checksOf(verified, [])).availableAtomic).toBe(0n);
    expect(summarizeScan(notes, pending, checksOf(verified, [])).availableCommitments).toEqual([]);
    expect(summarizeScan(notes, pending, checksOf(verified)).availableCommitments).toEqual([TRANSFER_NOTE, REFUND]);
  });

  it('keeps a disputed refund out of the balance and flags the disagreement', () => {
    const checks = new Map([[REFUND, { status: 'disputed' as const }]]);
    const summary = summarizeScan(notes, pending, checksOf(checks));
    expect(summary.availableAtomic).toBe(700_000_000n);
    expect(summary.pendingRefundAtomic).toBe(200_000_000n);
    expect(summary.refundDisputed).toBe(true);
  });
});

describe('spend-key provenance in scan notes', () => {
  it('carries a CLAIM buyer key index to later change notes with the same owner', () => {
    const indexedNotes = carrySpendKeyIndexes([
      { commitment: 'claim-note', ownerPk: 'one-time-owner', buyerKeyIndex: '17', spent: true },
      { commitment: 'transfer-change', ownerPk: 'one-time-owner', spent: false },
    ]);
    expect(indexedNotes.map((note) => note.spendKeyIndex)).toEqual(['17', '17']);
  });

  it('does not infer a spend key index across different owners', () => {
    const indexedNotes = carrySpendKeyIndexes([
      { commitment: 'claim-note', ownerPk: 'claim-owner', buyerKeyIndex: '17', spent: true },
      { commitment: 'other-note', ownerPk: 'other-owner', spent: false },
    ]);
    expect(indexedNotes[1].spendKeyIndex).toBeUndefined();
  });

  it('keeps public buyer indexes while filtering any spend secret from cursor records', () => {
    expect(withoutSecrets({
      commitment: 'claim-note',
      buyerKeyIndex: '17',
      buyerSpendSecret: 'test-secret-fixture',
    })).toEqual({ commitment: 'claim-note', buyerKeyIndex: '17' });
  });

  it('derives used MINT one-time spend keys for scanning without storing their secrets', async () => {
    const seedHex = '22'.repeat(32);
    const settlement = await import('zerosats-validator/market-settlement-browser');
    const expectedKey = await settlement.deriveMintOneTimeKeyFromSeed({ seedHex, keyIndex: 0 });
    const spendKeys = deduplicateSpendKeys([
      ...(await deriveMintSpendKeys(seedHex, 1)),
      ...(await deriveMintSpendKeys(seedHex, 1)),
    ]);
    expect(spendKeys).toEqual([{
      ownerPk: expectedKey.buyerPk,
      spendSecret: expectedKey.buyerSpendSecret,
    }]);
    expect(withoutSecrets({ ...spendKeys[0], nextMintKeyIndex: 1 })).toEqual({
      ownerPk: expectedKey.buyerPk,
      nextMintKeyIndex: 1,
    });
  });

  it('preserves a u64 buyer index without converting it through Number', () => {
    const maxBuyerKeyIndex = '18446744073709551615';
    const indexedNotes = carrySpendKeyIndexes([
      { commitment: 'claim-note', ownerPk: 'one-time-owner', buyerKeyIndex: maxBuyerKeyIndex, spent: true },
      { commitment: 'change-note', ownerPk: 'one-time-owner', spent: false },
    ]);
    expect(indexedNotes[1].spendKeyIndex).toBe(maxBuyerKeyIndex);
  });
});

describe('recovering private spend keys for cursor notes', () => {
  it('derives a CLAIM owner key from its public buyer index and verifies the owner', async () => {
    const seedHex = '22'.repeat(32);
    const settlement = await import('zerosats-validator/market-settlement-browser');
    const expectedKey = await settlement.deriveBuyerOneTimeKeyFromSeed({ seedHex, keyIndex: 17 });
    const result = await recoverBuyerSpendKeys([{
      commitment: 'claim-note',
      ownerPk: expectedKey.buyerPk,
      spendKeyIndex: '17',
      spent: false,
    }], seedHex, settlement.deriveBuyerOneTimeKeyFromSeed);
    expect(result).toEqual([{
      ownerPk: expectedKey.buyerPk,
      spendSecret: expectedKey.buyerSpendSecret,
    }]);
  });

  it('does not return a derived secret when the cursor owner does not match the key index', async () => {
    const settlement = await import('zerosats-validator/market-settlement-browser');
    const result = await recoverBuyerSpendKeys([{
      commitment: 'forged-note',
      ownerPk: '1',
      spendKeyIndex: '17',
      spent: false,
    }], '22'.repeat(32), settlement.deriveBuyerOneTimeKeyFromSeed);
    expect(result).toEqual([]);
  });
});

describe('scan paging', () => {
  it('reads every page until the node reports no next height', async () => {
    const requested: number[] = [];
    const block = (height: number) => ({
      height, hash: 'h', stateRoot: 's', firstLeafIndex: 0, leafCount: 0, leaves: [], noteRoot: '0', payloads: [],
    });
    const blocks = await readScanBlocks({
      notesScan: async (fromHeight) => {
        requested.push(fromHeight);
        return fromHeight === 0
          ? { height: 200, fromHeight, nextHeight: 144, blocks: [block(0)] }
          : { height: 200, fromHeight, nextHeight: null, blocks: [block(144)] };
      },
    }, 0);
    expect(requested).toEqual([0, 144]);
    expect(blocks.map((entry) => entry.height)).toEqual([0, 144]);
  });

  it('stops when a node does not advance', async () => {
    const source = { notesScan: async () => ({ height: 1, fromHeight: 0, nextHeight: 0, blocks: [] }) };
    await expect(readScanBlocks(source, 0)).rejects.toThrow('did not advance');
  });
});

describe('incremental scan cursor', () => {
  const seedHex = '11'.repeat(32);
  const wallet = { seedHex, ownerPk: '', spendSecret: '', viewSecretHex: '', viewPk: '' };
  beforeAll(async () => {
    const derivation = await import('zerosats-validator/market-key-derivation-browser');
    const { deriveSpendKeyIdentity } = await import('zerosats-validator/market-settlement-browser');
    const { spendSecret } = await derivation.deriveWalletIdentitySpendSecret({ seedHex });
    wallet.spendSecret = spendSecret;
    wallet.viewSecretHex = derivation.deriveViewSecretFromSeed({ seedHex, keyIndex: 0 });
    const privateKey = createPrivateKey({
      key: Buffer.from(`302e020100300506032b656e04220420${wallet.viewSecretHex}`, 'hex'),
      format: 'der',
      type: 'pkcs8',
    });
    const viewPk = Buffer.from(String(createPublicKey(privateKey).export({ format: 'jwk' }).x), 'base64url');
    wallet.viewPk = viewPk.toString('hex');
    wallet.ownerPk = (await deriveSpendKeyIdentity({ spendSecret, viewPk, network: 'regtest' })).ownerPk;
  });
  // A block hash for a label ('a0', 'b2'): the same label, the same block.
  const hx = (label: string) => Buffer.from(label).toString('hex').padEnd(64, '0');
  // Blocks without notes, each committed to by its stateRoot (scan v2 item 9).
  const chain = (labels: string[]) => committedChain(0, labels.length - 1, { hashOf: (height) => hx(labels[height]) });
  // A node answers through the scan checks, as a NodeApiClient does: each block keeps its wire form.
  const sourceFor = (blocks: Record<string, unknown>[], requested: number[]) => ({
    notesScan: async (fromHeight: number) => {
      requested.push(fromHeight);
      return validateNotes({ height: blocks.length - 1, fromHeight, nextHeight: null,
        blocks: blocks.slice(fromHeight) }) as unknown as NotesScanView;
    },
  });
  const advance = (cursor: ReturnType<typeof emptyScanCursor>, blocks: Record<string, unknown>[],
    requested: number[]) => advanceScanCursor({ cursor, wallet, network: 'regtest', source: sourceFor(blocks, requested) });

  it('scans from the start once, then re-reads only the rollback window to check for a reorg', async () => {
    const requested: number[] = [];
    const blocks = await chain(Array.from({ length: 40 }, (_value, height) => `a${height}`));
    const first = await advance(emptyScanCursor(), blocks, requested);
    expect(first.nextHeight).toBe(40);
    expect(first.recentBlocks).toHaveLength(32);
    expect(await advance(first, blocks, requested)).toBe(first);
    expect(requested).toEqual([0, 8]);
  });

  it('keeps a large BUY buyer index through node validation and counts its unspent note', async () => {
    const settlement = await import('zerosats-validator/market-settlement-browser');
    const buyerKeyIndex = '6325168098907922289';
    const buyerKey = await deriveBuyBuyerKey(seedHex, buyerKeyIndex);
    const nullifier = await settlement.computeNullifier({ rho: '1' }, buyerKey.buyerSpendSecret);
    const txid = 'ab'.repeat(32);
    const listingTxid = 'bc'.repeat(32);
    const valueAtomic = '1000000000000';
    const note = { commitment: '1', ownerPk: buyerKey.buyerPk, valueAtomic, spent: false as const,
      spendKeyIndex: buyerKeyIndex, nullifier };
    const block = { height: 1, hash: 'aa'.repeat(32), stateRoot: 'bb'.repeat(32), firstLeafIndex: 0,
      leafCount: 1, leaves: [note.commitment], noteRoot: await noteTreeRoot([note.commitment]), payloads: [],
      nullifiers: [], mints: [], claims: [], newCommitments: [{ leafIndex: 0, commitment: note.commitment,
        txid, type: 'BUY', sourceData: { listingTxid, lotIndex: 0, buyerPk: buyerKey.buyerPk,
          buyerKeyIndex, valueAtomic } }] } as NoteScanBlock;
    const validated = validateNotes({ height: 1, fromHeight: 0, nextHeight: null, blocks: [block] });
    const sourceData = (validated.blocks as NoteScanBlock[])[0].newCommitments?.[0].sourceData;
    expect(sourceData?.buyerKeyIndex).toBe(buyerKeyIndex);
    expect(note.spent).toBe(false);
    expect(note.nullifier).toMatch(/^[0-9]+$/);
    expect(note.spendKeyIndex).toBe(buyerKeyIndex);
    expect(summarizeScan([note], [], checksOf(new Map(), [buyerKey.buyerPk])).availableAtomic)
      .toBe(1_000_000_000_000n);
  });

  it('derives the BUY builder public key from the random index instead of the wallet identity', async () => {
    const buyerKeyIndex = '6325168098907922289';
    const settlement = await import('zerosats-validator/market-settlement-browser');
    const expected = await settlement.deriveBuyerOneTimeKeyFromSeed({ seedHex, keyIndex: buyerKeyIndex });
    const actual = await deriveBuyBuyerKey(seedHex, buyerKeyIndex);
    expect(actual.buyerPk).toBe(expected.buyerPk);
    expect(actual.buyerPk).not.toBe(wallet.ownerPk);
  });

  // Two MINTs in flight at once (mint-key-reservation.ts) may confirm in the other order.
  it('finds a MINT that confirms after one with a higher key index, in a later scan and in one scan', async () => {
    const settlement = await import('zerosats-validator/market-settlement-browser');
    const mintAt = async (height: number, keyIndex: number) => {
      const { buyerPk } = await settlement.deriveMintOneTimeKeyFromSeed({ seedHex, keyIndex });
      return committedBlock({ height, hash: hx(`a${height}`), extra: { mints: [{ txid: `${keyIndex}d`.padStart(64, '0'),
        buyerPk, shares: 1, allocatedAtomic: '900000000000', entitlementIds: [`${keyIndex + 70}`] }] } });
    };
    const blocks = [...await chain(['a0']), await mintAt(1, 1), await mintAt(2, 0)];
    const indexesOf = (cursor: ReturnType<typeof emptyScanCursor>) => cursor.entitlements
      .map((entry) => [entry.mintKeyIndex, entry.height]);
    const first = await advance(emptyScanCursor(), blocks.slice(0, 2), []);
    expect(first.nextMintKeyIndex).toBe(2);
    const later = await advance(first, blocks, []);
    expect(indexesOf(later)).toEqual([[1, 1], [0, 2]]);
    expect(later.nextMintKeyIndex).toBe(2);
    expect(indexesOf(await advance(emptyScanCursor(), blocks, []))).toEqual([[1, 1], [0, 2]]);
    expect(await advance(later, blocks, [])).toBe(later);
  });

  it('keeps earlier unrecognized records counted when later blocks have none', async () => {
    const requested: number[] = [];
    const first = await advance(emptyScanCursor(), await chain(['a0', 'a1']), requested);
    expect(first.unrecognizedCommitmentCount).toBe(0);
    const next = await advance({ ...first, unrecognizedCommitmentCount: 2 }, await chain(['a0', 'a1', 'a2']),
      requested);
    expect(next.nextHeight).toBe(3);
    expect(next.unrecognizedCommitmentCount).toBe(2);
  });

  it('rolls back to the fork on a reorg and scans only the new branch', async () => {
    const requested: number[] = [];
    const first = await advance(emptyScanCursor(), await chain(['a0', 'a1', 'a2', 'a3']), requested);
    const next = await advance(first, await chain(['a0', 'a1', 'b2', 'b3', 'b4']), requested);
    expect(requested).toEqual([0, 0]);
    expect(next.nextHeight).toBe(5);
    expect(next.recentBlocks.map((block) => block.hash)).toEqual(['a0', 'a1', 'b2', 'b3', 'b4'].map(hx));
  });

  it('rescans from the start when no recorded block survives (a reorg deeper than the window)', async () => {
    const requested: number[] = [];
    const first = await advance(emptyScanCursor(), await chain(['a0', 'a1', 'a2']), requested);
    const next = await advance(first, await chain(['b0', 'b1', 'b2', 'b3']), requested);
    expect(requested).toEqual([0, 0, 0]);
    expect(next.recentBlocks.map((block) => block.hash)).toEqual(['b0', 'b1', 'b2', 'b3'].map(hx));
  });

  it('records a sale of an own lot from the public BUY record and drops it when a reorg removes its block', async () => {
    const requested: number[] = [];
    const listingTxid = 'cd'.repeat(32);
    const saleTxid = 'ef'.repeat(32);
    const first = await advance(emptyScanCursor(), await chain(['a0', 'a1', 'a2']), requested);
    // A listing the scanner recognized from this wallet's LIST carries the view key index it was found with.
    const ownListing = { listingTxid, shareTableAtomic: ['100', '250'], height: 1, viewKeyIndex: 1 };
    const withListing = { ...first, listings: [ownListing] };
    const saleBlock = await committedBlock({ height: 3, hash: hx('a3'), leaves: ['5'], extra: {
      newCommitments: [{ leafIndex: 0, commitment: '5', txid: saleTxid, type: 'BUY',
        sourceData: { listingTxid, lotIndex: 1, buyerPk: '7', buyerKeyIndex: '3', valueAtomic: '250' } }],
    } });
    const sold = await advance(withListing, [...await chain(['a0', 'a1', 'a2']), saleBlock], requested);
    expect(sold.sales).toEqual([{ listingTxid, lotIndex: 1, txid: saleTxid, height: 3, valueAtomic: '250' }]);
    const reorged = await advance(sold, await chain(['a0', 'a1', 'a2', 'b3']), requested);
    expect(reorged.recentBlocks.map((block) => block.hash)).toEqual(['a0', 'a1', 'a2', 'b3'].map(hx));
    expect(reorged.sales).toEqual([]);
    expect(reorged.listings.map((listing) => [listing.listingTxid, listing.height])).toEqual([[listingTxid, 1]]);
  });

  // Scan v2, item 9: the scanner's committed-root checks refuse it before the wallet's own tree does.
  it('refuses a node whose leaves do not add up to its noteRoot, leaving the cursor as it was', async () => {
    const requested: number[] = [];
    const bad = [await committedBlock({ height: 0, hash: hx('a0'), noteRoot: '12345' })];
    await expect(advance(emptyScanCursor(), bad, requested)).rejects.toMatchObject({ code: 'NOTE_SCAN_ROOT_MISMATCH' });
  });
});
