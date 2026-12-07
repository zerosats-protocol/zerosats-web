// Scan v2 (validator a28947a89): the cursor keeps scanAcc, the running hash of the blocks it replayed, after its
// last block and after each block of the rollback window. It is worked out here from the blocks as the wire sent
// them (FRONTEND-NOTES L-4), starting from scanAccSeed(network) for a cursor that has scanned nothing yet. A block
// whose own scanAcc differs from it is the node's data not adding up: SCAN_ACC_MISMATCH, handled as
// NOTE_TREE_ROOT_MISMATCH is (node-wallet-balance.ts: the next node is scanned, this cursor is not kept). A block
// without its wire form (built by a test, not read from a node) leaves the value unknown from there on.
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { NodeApiError } from '../api/node-client-errors';
import type { NoteScanBlock } from '../api/node-scan-types';
import { REORG_WINDOW_BLOCKS, type ScanCursor } from './scan-cursor';

export const SCAN_ACC_MISMATCH = 'SCAN_ACC_MISMATCH';

// The cursor's recentBlocks and scanAcc after `newBlocks`. Each block's noteRoot is the local tree's root after it
// (extendNoteTree checks them all).
export async function scanAccWindow(cursor: ScanCursor, newBlocks: readonly NoteScanBlock[], network: ZsatNetwork):
  Promise<Pick<ScanCursor, 'recentBlocks' | 'scanAcc'>> {
  const { nextScanAcc, scanAccSeed } = await import('zerosats-validator/scan-digests');
  let scanAcc = cursor.nextHeight === 0 ? scanAccSeed(network) : cursor.scanAcc;
  const recorded = newBlocks.map(({ height, hash, noteRoot, scanAcc: served, wire }) => {
    scanAcc = scanAcc === undefined || wire === undefined ? undefined : nextScanAcc(scanAcc, wire);
    if (served !== undefined && scanAcc !== undefined && served !== scanAcc) {
      throw new NodeApiError(SCAN_ACC_MISMATCH, `the node's scanAcc at ${height} does not match its blocks`);
    }
    return { height, hash, noteRoot, ...(scanAcc === undefined ? {} : { scanAcc }) };
  });
  return {
    recentBlocks: [...cursor.recentBlocks, ...recorded].slice(-REORG_WINDOW_BLOCKS),
    ...(scanAcc === undefined ? {} : { scanAcc }),
  };
}
