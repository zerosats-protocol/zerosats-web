import { NodeApiError } from './node-client-errors';
import { MAX_LIST_LOTS } from 'zerosats-validator/consensus/params';
import { MAX_PRESIGN_PSBT_CHARS } from './node-listing-presigs-validation';

// A price view contains bounded history and maps; cap its wire bytes before JSON decoding as well. The explorer
// answers the market page reads (a page of block summaries, one block) share the cap.
const MAX_MARKET_PRICE_RESPONSE_BYTES = 1_000_000;
// Each PSBT is capped by the node's presig store; the remainder covers the bounded JSON envelope.
const MAX_LISTING_PRESIG_RESPONSE_BYTES = MAX_LIST_LOTS * MAX_PRESIGN_PSBT_CHARS + 2_048;

// The node refuses to send a state proof above 256 KB (STATE_PROOF_TOO_LARGE); the wallet reads no more than that.
export const MAX_STATE_PROOF_RESPONSE_BYTES = 256 * 1024;

// The node's cap on a /notes/scan answer: only a page of one very large block comes near it.
// COPY of the validator's MAX_SNAPSHOT_RESPONSE_BYTES (node-api/server.mjs), which browser code cannot import yet: it
// must stay equal to the pinned validator's value. When the validator exports it, import it instead of this copy.
export const MAX_SCAN_RESPONSE_BYTES = 32_000_000;

export function isStateProofPath(path: string): boolean {
  return path.startsWith('/buy-proof/') || path.startsWith('/state-proof');
}

// Answers read with a byte bound before JSON decoding, with their size kept for the scan page checks.
export function hasBoundedNodeBody(path: string): boolean {
  return path === '/market/price' || path.startsWith('/listings/') || isStateProofPath(path)
    || path.startsWith('/notes/scan') || path.startsWith('/explorer/');
}

function responseByteLimit(path: string): number {
  if (isStateProofPath(path)) return MAX_STATE_PROOF_RESPONSE_BYTES;
  if (path.startsWith('/notes/scan')) return MAX_SCAN_RESPONSE_BYTES;
  return path.startsWith('/listings/') ? MAX_LISTING_PRESIG_RESPONSE_BYTES : MAX_MARKET_PRICE_RESPONSE_BYTES;
}

export async function readBoundedNodeBody(response: Response, path: string): Promise<unknown> {
  return (await readBoundedNodeBodyWithSize(response, path)).body;
}

export async function readBoundedNodeBodyWithSize(response: Response, path: string): Promise<{
  body: unknown; bytes: number;
}> {
  const maximumBytes = responseByteLimit(path);
  if (!response.body) throw new NodeApiError('INVALID_RESPONSE', `${path} response has no body`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maximumBytes) {
      await reader.cancel();
      // A scan page this large is asked for again with fewer blocks (node-scan-pages.ts).
      throw new NodeApiError(path.startsWith('/notes/scan') ? 'SCAN_PAGE_TOO_LARGE' : 'INVALID_RESPONSE',
        `${path} response exceeds byte limit`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { body: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), bytes: size };
}
