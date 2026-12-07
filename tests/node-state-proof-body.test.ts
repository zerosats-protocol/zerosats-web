import { describe, expect, it } from 'vitest';
import { NodeApiClient } from '../src/api/node-client';
import { MAX_STATE_PROOF_RESPONSE_BYTES, readBoundedNodeBody } from '../src/api/node-price-body';

// A response whose body arrives in chunks, so the byte limit is enforced while reading, before any parsing.
function chunkedResponse(totalBytes: number, chunkBytes = 16 * 1024, onCancel?: () => void): Response {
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

describe('state proof response size', () => {
  it('reads a body of exactly 256 KB', async () => {
    await expect(readBoundedNodeBody(chunkedResponse(MAX_STATE_PROOF_RESPONSE_BYTES), '/buy-proof/x/0'))
      .resolves.toBeTypeOf('string');
  });

  it('aborts and rejects a body above 256 KB without reading the rest', async () => {
    let cancelled = false;
    const response = chunkedResponse(MAX_STATE_PROOF_RESPONSE_BYTES * 4, 16 * 1024, () => { cancelled = true; });
    await expect(readBoundedNodeBody(response, '/state-proof?item=x')).rejects
      .toMatchObject({ code: 'INVALID_RESPONSE' });
    expect(cancelled).toBe(true);
  });

  it('applies to /buy-proof requests made through the node client', async () => {
    const listing = 'a'.repeat(64);
    const client = new NodeApiClient('http://node.test', {
      fetcher: async () => chunkedResponse(MAX_STATE_PROOF_RESPONSE_BYTES + 1),
      retryDelaysMs: [],
    });
    await expect(client.buyProof(listing, 0, '0014' + '44'.repeat(20))).rejects
      .toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
