import { describe, expect, it } from 'vitest';
import { SCAN_ACC_VERSION, nextScanAcc, scanAccOverBlocks, scanAccSeed } from 'zerosats-validator/scan-digests';
import { NodeApiClient, type NoteScanBlock } from '../src/api/node-client';
import { KNOWN_SCAN_ACC_VERSION } from '../src/api/node-scan-types';
import { validateNotes } from '../src/api/node-scan-validation';
import { readScanCommitment } from '../src/api/scan-commitment';

// Scan v2 (validator a28947a89): each /notes/scan block may carry scanAcc, the running hash of the blocks a wallet
// replays. It is computed over the block as the wire sent it (FRONTEND-NOTES L-4), read per block (L-5), and a
// version this site does not know counts as no scanAcc.
const EMPTY_BLOCK = {
  height: 5, hash: 'ab'.repeat(32), stateRoot: 'cd'.repeat(32), firstLeafIndex: 0, leafCount: 0, leaves: [],
  noteRoot: '0', payloads: [], newCommitments: [], refunds: [], nullifiers: [], mints: [], claims: [],
  payloadDecodeFailureCount: 0, frontier: [], previousNoteRoot: '0', stateRootGroupRoots: { notes: '11'.repeat(32) },
};
// ENCODING.md "Wallet scan v2 hashes": the regtest seed, then EMPTY_BLOCK.
const EMPTY_BLOCK_SCAN_ACC = 'db4ac5e30c223e1db6e7c927b368cdfbb6b6728119d1dca91c3252a90acdc440';
// The validator's FULL_BLOCK (test/scan-accumulator.test.mjs): its commitment record has a txIndex the checks drop.
const FULL_BLOCK = {
  ...EMPTY_BLOCK, firstLeafIndex: 7, leafCount: 1, leaves: ['12345'], noteRoot: '67890',
  payloads: [{ txid: '01'.repeat(32), txIndex: 1, payloadHex: '5a53' }],
  newCommitments: [{ leafIndex: 7, commitment: '12345', txid: '01'.repeat(32), type: 'MINT', ciphertextHex: 'aa',
    txIndex: 1, sourceData: { role: 'buyer', buyerPk: '9', unitPriceSats: 15 } }],
  refunds: [{ listingTxid: '02'.repeat(32), lotIndex: 0, spendingTxid: '03'.repeat(32), commitment: '4' }],
  nullifiers: ['555'],
  mints: [{ txid: '01'.repeat(32), buyerPk: '9', shares: '1', entitlementIds: ['e1'] }],
  claims: [{ txid: '04'.repeat(32), entitlementIds: ['e0'], note: { commitment: '6', rho: '7', valueAtomic: '8' } }],
};

const page = (blocks: unknown[], extra: Record<string, unknown> = { scanAccVersion: 1 }) => ({
  height: 9, fromHeight: 5, nextHeight: null, blocks, ...extra,
});
const checkedBlocks = (value: unknown) => (validateNotes(value) as { blocks: NoteScanBlock[] }).blocks;

describe('scanAcc on /notes/scan blocks', () => {
  it('knows the version the pinned validator writes', () => {
    expect(KNOWN_SCAN_ACC_VERSION).toBe(SCAN_ACC_VERSION);
  });

  it('keeps the block as the wire sent it, and the fixed vector holds over it', () => {
    const [block] = checkedBlocks(page([{ ...EMPTY_BLOCK, scanAcc: EMPTY_BLOCK_SCAN_ACC }]));
    expect(block.scanAcc).toBe(EMPTY_BLOCK_SCAN_ACC);
    expect(scanAccOverBlocks(scanAccSeed('regtest'), [block.wire!])).toBe(EMPTY_BLOCK_SCAN_ACC);
    expect(Object.keys(block)).not.toContain('wire');
  });

  // L-4: the checks rebuild each block from the fields they know, so a hash over the checked block is wrong.
  it('gives the node\'s value over the wire block only, not over the checked one', () => {
    const [block] = checkedBlocks(page([{ ...FULL_BLOCK, height: 6 }]));
    const seed = scanAccSeed('regtest');
    expect(scanAccOverBlocks(seed, [block.wire!])).toBe(nextScanAcc(seed, { ...FULL_BLOCK, height: 6 }));
    expect(scanAccOverBlocks(seed, [{ ...block }])).not.toBe(scanAccOverBlocks(seed, [block.wire!]));
  });

  // L-5: a node restored from a checkpoint sends the page version but no scanAcc on its blocks.
  it('reads scanAcc block by block', () => {
    const blocks = checkedBlocks(page([{ ...EMPTY_BLOCK, scanAcc: EMPTY_BLOCK_SCAN_ACC },
      { ...EMPTY_BLOCK, height: 6 }]));
    expect(blocks.map((block) => block.scanAcc)).toEqual([EMPTY_BLOCK_SCAN_ACC, undefined]);
  });

  it('leaves scanAcc out of a page in a version this site does not know, or with no version', () => {
    const withAcc = [{ ...EMPTY_BLOCK, scanAcc: EMPTY_BLOCK_SCAN_ACC }];
    expect(checkedBlocks(page(withAcc, { scanAccVersion: 2 }))[0].scanAcc).toBeUndefined();
    expect(checkedBlocks(page(withAcc, {}))[0].scanAcc).toBeUndefined();
  });

  it('refuses a page with a scanAcc that is not a 32-byte hex value', () => {
    expect(() => validateNotes(page([{ ...EMPTY_BLOCK, scanAcc: 'AB'.repeat(32) }]))).toThrow('scanAcc');
  });
});

describe('GET /notes/scan-commitment/:height', () => {
  const commitment = { version: 1, height: 5, hash: 'ab'.repeat(32), stateRoot: 'cd'.repeat(32), noteRoot: '0',
    scanAcc: EMPTY_BLOCK_SCAN_ACC };
  const node = (status: number, body: unknown) => {
    const asked: string[] = [];
    const client = new NodeApiClient('https://node.example', { retryDelaysMs: [], fetcher: async (input) => {
      asked.push(new URL(String(input)).pathname);
      return new Response(JSON.stringify(body), { status });
    } });
    return { client, asked };
  };

  it('reads one block\'s hash, roots and scanAcc', async () => {
    const { client, asked } = node(200, commitment);
    const { version: _version, ...expected } = commitment;
    await expect(readScanCommitment(client, 5)).resolves.toEqual(expected);
    expect(asked).toEqual(['/notes/scan-commitment/5']);
  });

  it('gives none, without marking the node offline, when the node has no commitment there', async () => {
    const { client } = node(404, { error: { code: 'NOT_FOUND', message: 'no scan commitment' } });
    await expect(readScanCommitment(client, 5)).resolves.toBeNull();
    expect(client.isOffline).toBe(false);
  });

  it('gives none for a version this site does not know', async () => {
    const { client } = node(200, { ...commitment, version: 2 });
    await expect(readScanCommitment(client, 5)).resolves.toBeNull();
  });

  it('refuses an answer for another height or with a malformed value', async () => {
    await expect(readScanCommitment(node(200, { ...commitment, height: 6 }).client, 5))
      .rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(readScanCommitment(node(200, { ...commitment, scanAcc: 'x' }).client, 5))
      .rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
