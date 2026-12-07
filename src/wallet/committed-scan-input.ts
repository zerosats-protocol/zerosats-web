// Scan v2, item 9 (DESIGN-SCAN-V2 2.1, step 2): the validator's scanner checks every block against what its stateRoot
// commits to: the noteRoot through the state root's notes group (stateRootGroupRoots), the prior note tree frontier
// of the first block, contiguous heights, and each block's leaves and records. Its input needs, besides the checked
// block, the fields the checks above leave out (taken from the block as the wire sent it), and where the scan starts:
// the network's initialScanStart for a cursor that has scanned nothing, otherwise the cursor's last block. Until
// scan v2 the scanner ran with these checks off on signet (requireCommittedRoots: false, a mainnet blocker).
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import type { NoteScanBlock } from '../api/node-scan-types';
import type { ScanCursor } from './scan-cursor';

const COMMITTED_FIELDS = ['stateRootGroupRoots', 'frontier', 'previousNoteRoot'] as const;

export async function committedScanInput(cursor: ScanCursor, blocks: readonly NoteScanBlock[], network: ZsatNetwork) {
  const last = cursor.recentBlocks.find((block) => block.height === cursor.nextHeight - 1);
  const expectedStart = cursor.nextHeight === 0
    ? await (await import('zerosats-validator/market-settlement-browser')).initialScanStart(network)
    : { height: cursor.nextHeight - 1, leafCount: cursor.noteTree?.leafCount ?? -1, noteRoot: last?.noteRoot ?? '' };
  return {
    requireCommittedRoots: true,
    expectedStart,
    blocks: blocks.map((block) => ({ ...block,
      ...Object.fromEntries(COMMITTED_FIELDS.map((field) => [field, block.wire?.[field]])) })) as never,
  };
}
