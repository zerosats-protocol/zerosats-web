import { describe, expect, it } from 'vitest';
import { NodeApiClient } from '../src/api/node-client';
import { MAX_SCAN_RESPONSE_BYTES, readBoundedNodeBodyWithSize } from '../src/api/node-price-body';
import { readScanPage } from '../src/api/node-scan-pages';

// A /notes/scan answer is read with the node's own answer cap, MAX_SNAPSHOT_RESPONSE_BYTES (32,000,000): past it the
// read stops at once and the page is SCAN_PAGE_TOO_LARGE, which the reader answers by asking for fewer blocks.
function chunkedResponse(totalBytes: number, onCancel?: () => void): Response {
  const chunkBytes = 4 * 1024 * 1024;
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= totalBytes) {
        controller.close();
        return;
      }
      const size = Math.min(chunkBytes, totalBytes - sent);
      // Valid JSON only when complete: a string of spaces inside quotes.
      const bytes = new Uint8Array(size).fill(0x20);
      if (sent === 0) bytes[0] = 0x22;
      sent += size;
      if (sent === totalBytes) bytes[size - 1] = 0x22;
      controller.enqueue(bytes);
    },
    cancel() { onCancel?.(); },
  });
  return new Response(stream, { status: 200 });
}

const HASH = 'ab'.repeat(32);
const oneBlockPage = (fromHeight: number) => JSON.stringify({ height: fromHeight, fromHeight, nextHeight: null,
  blocks: [{ height: fromHeight, hash: HASH, stateRoot: HASH, firstLeafIndex: 0, leafCount: 0, leaves: [],
    newCommitments: [], noteRoot: '9', payloads: [], refunds: [], nullifiers: [], mints: [], claims: [] }] });

describe('the /notes/scan answer cap', () => {
  it('reads an answer of exactly the cap and keeps its size', async () => {
    const read = await readBoundedNodeBodyWithSize(chunkedResponse(MAX_SCAN_RESPONSE_BYTES),
      '/notes/scan?fromHeight=0&limit=1');
    expect(read.bytes).toBe(MAX_SCAN_RESPONSE_BYTES);
  });

  it('stops reading one byte past the cap and calls the page SCAN_PAGE_TOO_LARGE', async () => {
    let cancelled = false;
    const response = chunkedResponse(MAX_SCAN_RESPONSE_BYTES * 2, () => { cancelled = true; });
    await expect(readBoundedNodeBodyWithSize(response, '/notes/scan?fromHeight=0&limit=144'))
      .rejects.toMatchObject({ code: 'SCAN_PAGE_TOO_LARGE' });
    expect(cancelled).toBe(true);
    // Other answers keep their own caps and stay INVALID_RESPONSE.
    await expect(readBoundedNodeBodyWithSize(chunkedResponse(2_000_000), '/market/price'))
      .rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('asks again with fewer blocks until a page fits under the cap, and gives up past it at one block', async () => {
    const asked: string[] = [];
    const fitsAtOne = new NodeApiClient('https://node.example', { fetcher: async (input) => {
      const limit = new URL(String(input)).searchParams.get('limit');
      asked.push(limit ?? '');
      return limit === '1' ? new Response(oneBlockPage(7), { status: 200 })
        : chunkedResponse(MAX_SCAN_RESPONSE_BYTES + 1);
    } });
    const answered = await readScanPage(fitsAtOne, 7);
    expect(answered.limit).toBe(1);
    expect(answered.view.blocks).toHaveLength(1);
    expect(asked).toEqual(['144', '72', '36', '18', '9', '4', '2', '1']);
    const neverFits = new NodeApiClient('https://node.example', {
      fetcher: async () => chunkedResponse(MAX_SCAN_RESPONSE_BYTES + 1) });
    await expect(readScanPage(neverFits, 7, 2)).rejects.toMatchObject({ code: 'SCAN_PAGE_TOO_LARGE' });
  }, 60_000);
});
