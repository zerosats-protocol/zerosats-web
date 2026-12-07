import { NodeApiError } from './node-client-errors';
import type { NotesScanView } from './node-scan-types';

const MAX_SCAN_BLOCKS_PER_PAGE = 144;

export type ScanPageSource = { notesScan(fromHeight: number, limit?: number): Promise<NotesScanView> };

// One /notes/scan page from fromHeight. A page too large for its checks (SCAN_PAGE_TOO_LARGE: past the node's byte
// budget with more than one block, or past the answer cap) is asked for again with half as many blocks, down to one;
// a page of one block is never refused for its size short of the cap. Returns the limit that was answered, so the
// next page can start near it.
export async function readScanPage(source: ScanPageSource, fromHeight: number, limit = MAX_SCAN_BLOCKS_PER_PAGE):
  Promise<{ view: NotesScanView; limit: number }> {
  for (let current = limit; ; current = Math.max(1, Math.floor(current / 2))) {
    try {
      return { view: await source.notesScan(fromHeight, current), limit: current };
    } catch (error) {
      if (current === 1 || !(error instanceof NodeApiError) || error.code !== 'SCAN_PAGE_TOO_LARGE') throw error;
    }
  }
}

// The limit for the page after one answered at `limit`: back up towards a full page, doubling each time.
export function nextScanPageLimit(limit: number): number {
  return Math.min(MAX_SCAN_BLOCKS_PER_PAGE, limit * 2);
}
