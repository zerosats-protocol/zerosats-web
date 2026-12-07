import { describe, expect, it } from 'vitest';
import { NodeApiClient, NodeApiError, type NotesScanView } from '../src/api/node-client';
import { SCAN_PAGE_BYTE_BUDGET, scanPageRequest, validateNotes } from '../src/api/node-scan-validation';
import { nextScanPageLimit, readScanPage } from '../src/api/node-scan-pages';
import { readScanBlocks } from '../src/wallet/node-wallet-scan';

// /notes/scan pages follow the node's own rules (validator 2c1cf1774 node-api/views.mjs notesScanView): up to `limit`
// blocks in height order, ended early by a byte budget, at least one block however large, and no fixed number of
// records. The page's old cap of 500 records would have stopped every wallet scan for good once about 70 ZSAT
// transactions landed in 144 blocks.
const HASH = 'ab'.repeat(32);

// A block at `height` whose `leafCount` new leaves start at `firstLeafIndex`, each with its newCommitments record and
// a nullifier, as the node's chain follower writes them.
function block(height: number, firstLeafIndex: number, leafCount: number) {
  const leaves = Array.from({ length: leafCount }, (_, index) => String(1000 + firstLeafIndex + index));
  return {
    height, hash: HASH, stateRoot: HASH, firstLeafIndex, leafCount, leaves,
    newCommitments: leaves.map((commitment, index) => ({ leafIndex: firstLeafIndex + index, commitment, txid: HASH,
      type: 'TRANSFER' })),
    noteRoot: '99', payloads: [], refunds: [], nullifiers: leaves.map((leaf) => `7${leaf}`), mints: [], claims: [],
  };
}

function page(blocks: unknown[], fromHeight = 10, nextHeight: number | null = null, height = 20) {
  return { height, fromHeight, nextHeight, blocks };
}

const request = (bytes?: number) => scanPageRequest('/notes/scan?fromHeight=10&limit=144', bytes);
const invalid = (value: unknown, message: string) => expect(() => validateNotes(value, request())).toThrow(message);

describe('/notes/scan pages', () => {
  it('accepts far more than 500 records on one page', () => {
    const blocks = [block(10, 0, 300), block(11, 300, 300)];
    const checked = validateNotes(page(blocks), request(1_400_000)) as { blocks: unknown[] };
    expect(checked.blocks).toHaveLength(2);
  });

  it('reads the requested range from the path', () => {
    expect(scanPageRequest('/notes/scan?fromHeight=10&limit=36', 5)).toEqual({ fromHeight: 10, limit: 36, bytes: 5 });
    expect(scanPageRequest('/notes/scan')).toEqual({ limit: 144 });
  });

  it('accepts heights the node skipped, and a page it ended early', () => {
    expect(() => validateNotes(page([block(10, 0, 1), block(12, 1, 2)]), request())).not.toThrow();
    expect(() => validateNotes(page([block(10, 0, 1), block(11, 1, 1)], 10, 12), request())).not.toThrow();
  });

  it('refuses a page that does not answer the request or breaks its own height order', () => {
    expect(() => validateNotes(page([block(11, 0, 1)], 11), request())).toThrow('requested range');
    expect(() => validateNotes(page([block(10, 0, 1), block(11, 1, 1)]),
      scanPageRequest('/notes/scan?fromHeight=10&limit=1'))).toThrow('requested range');
    invalid(page([block(9, 0, 1)]), 'height order');
    invalid(page([block(11, 0, 1), block(11, 1, 1)]), 'height order');
    invalid(page([block(12, 0, 1), block(11, 1, 1)]), 'height order');
    invalid(page([block(10, 0, 1), block(12, 1, 1)], 10, 12), 'height order');
    invalid(page([block(21, 0, 1)]), 'height order');
    invalid(page([], 10, 10), 'nextHeight');
    invalid(page([block(10, 0, 1)], 10, 21), 'nextHeight');
  });

  it('refuses leaf ranges that do not follow on, and commitment records that do not match the leaves', () => {
    invalid(page([block(10, 0, 2), block(11, 3, 1)]), 'leaf range');
    const short = block(10, 0, 2);
    invalid(page([{ ...short, newCommitments: short.newCommitments.slice(1) }]), 'one record per new leaf');
    invalid(page([{ ...short, newCommitments: [{ ...short.newCommitments[0], commitment: '5' },
      short.newCommitments[1]] }]), 'one record per new leaf');
  });

  it('keeps a page of more than one block within the node byte budget; one block may be larger', () => {
    const two = page([block(10, 0, 1), block(11, 1, 1)]);
    expect(() => validateNotes(two, request(SCAN_PAGE_BYTE_BUDGET))).not.toThrow();
    expect(() => validateNotes(two, request(SCAN_PAGE_BYTE_BUDGET + 20_000)))
      .toThrow(expect.objectContaining({ code: 'SCAN_PAGE_TOO_LARGE' }));
    expect(() => validateNotes(page([block(10, 0, 1)]), request(20_000_000))).not.toThrow();
  });

  it('measures the answer and sends a page past the budget back as SCAN_PAGE_TOO_LARGE', async () => {
    const big = page([{ ...block(10, 0, 1), payloads: [{ txid: HASH, txIndex: 1, payloadHex: 'ab'.repeat(400_000) }] },
      { ...block(11, 1, 1), payloads: [{ txid: HASH, txIndex: 1, payloadHex: 'cd'.repeat(400_000) }] }]);
    const client = new NodeApiClient('https://node.example', {
      fetcher: async () => new Response(JSON.stringify(big), { status: 200 }) });
    await expect(client.notesScan(10, 144)).rejects.toMatchObject({ code: 'SCAN_PAGE_TOO_LARGE' });
    const one = page([big.blocks[0]], 10, 11);
    const single = new NodeApiClient('https://node.example', {
      fetcher: async () => new Response(JSON.stringify(one), { status: 200 }) });
    expect((await single.notesScan(10, 1)).blocks).toHaveLength(1);
  });
});

describe('reading scan pages', () => {
  // A node whose pages are too large for the page checks above `fits` blocks.
  function source(fits: number, tip = 20) {
    const asked: number[] = [];
    return {
      asked,
      async notesScan(fromHeight: number, limit = 144): Promise<NotesScanView> {
        asked.push(limit);
        if (limit > fits) throw new NodeApiError('SCAN_PAGE_TOO_LARGE', 'too large');
        const last = Math.min(tip, fromHeight + limit - 1);
        const blocks = Array.from({ length: last - fromHeight + 1 }, (_, index) => block(fromHeight + index,
          fromHeight + index, 1));
        return { height: tip, fromHeight, nextHeight: last < tip ? last + 1 : null, blocks } as never;
      },
    };
  }

  it('asks again with half as many blocks until a page fits, down to one', async () => {
    const node = source(9);
    expect((await readScanPage(node, 0)).limit).toBe(9);
    expect(node.asked).toEqual([144, 72, 36, 18, 9]);
    const none = source(0);
    await expect(readScanPage(none, 0)).rejects.toMatchObject({ code: 'SCAN_PAGE_TOO_LARGE' });
    expect(none.asked.at(-1)).toBe(1);
  });

  it('does not ask again for an answer that is wrong rather than large', async () => {
    const asked: number[] = [];
    const wrong = { async notesScan(_from: number, limit = 144): Promise<NotesScanView> {
      asked.push(limit);
      throw new NodeApiError('INVALID_RESPONSE', 'bad');
    } };
    await expect(readScanPage(wrong, 0)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    expect(asked).toEqual([144]);
  });

  it('reads every block to the tip, growing the page back towards full after a small one', async () => {
    const node = source(4, 40);
    const blocks = await readScanBlocks(node, 0);
    expect(blocks.map((entry) => entry.height)).toEqual(Array.from({ length: 41 }, (_, index) => index));
    expect(node.asked.slice(0, 7)).toEqual([144, 72, 36, 18, 9, 4, 8]);
    expect(nextScanPageLimit(100)).toBe(144);
  });
});
