// A spend proves its inputs against the local note tree. That tree is built from one node's /notes/scan leaves and
// checked only against the same node's noteRoot of each block, while the full check (node-pool.ts, AGENTS.md §14)
// compares state roots. So before a spend is built, the agreeing nodes of a full check must report the tree's own
// root for the block it ends at: at least two thirds of them, and none a different one. A node serving invented
// leaves (a refund that never happened, CTO 2026-11-28) then stops the spend here, before anything is signed, instead
// of producing a transaction consensus rejects after its bitcoin fee is paid.
// Scan v2 (validator a28947a89): the nodes are asked for their scan commitment of that block (hash, roots and
// scanAcc). Where the cursor knows its scanAcc, that is compared too: it covers every block the wallet replayed,
// nullifiers and mints included, which the noteRoot alone does not (mainnet checklist M2). A node with no commitment
// there (404, a checkpoint-restored node, an unknown version) or no answer leaves the block unchecked.
import { getAgreeingNodesForWallet } from '../api/node-data-source';
import { readScanCommitment, type ScanCommitmentSource } from '../api/scan-commitment';
import { NodeApiError } from '../api/node-client-errors';
import { codedError } from './node-transaction-shared';
import { requireSecondNode, secondNodeRequired } from './second-node-rule';
import type { ScanCursor } from './scan-cursor';
import { loadWalletBrowser } from './wallet-browser-loader';

// How long a node that has not reached the tree's block yet is waited for, and how often it is asked again.
export const NOTE_ROOT_WAIT_MS = 30_000;
export const NOTE_ROOT_POLL_MS = 2_000;

type BlockRoot = { hash: string; noteRoot: string; scanAcc?: string };
type Waiting = { waitMs: number; pollMs: number };

// The hash, noteRoot and scanAcc a node commits to for `height`, or null when it has none in time (not reached yet,
// no commitment there) or does not answer.
async function blockRootAt(source: ScanCommitmentSource, height: number, waiting: Waiting): Promise<BlockRoot | null> {
  const deadline = Date.now() + waiting.waitMs;
  for (;;) {
    try {
      const commitment = await readScanCommitment(source, height);
      if (commitment !== null) return commitment;
    } catch (error) {
      if (!(error instanceof NodeApiError)) throw error;
    }
    if (Date.now() + waiting.pollMs > deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, waiting.pollMs));
  }
}

// Whether a node's commitment gives the block the cursor recorded: the same hash and noteRoot, and the same scanAcc
// where the cursor knows it.
const sameBlock = (answer: BlockRoot, local: BlockRoot) => answer.hash === local.hash
  && answer.noteRoot === local.noteRoot && (local.scanAcc === undefined || answer.scanAcc === local.scanAcc);

// Against the agreeing nodes of a new full check, of which a build configured with two or more nodes needs two, and
// a scan another node confirmed (second-node-rule.ts).
export async function requireAgreedNoteRoot(cursor: ScanCursor): Promise<void> {
  const { nodes } = await getAgreeingNodesForWallet();
  requireSecondNode(cursor, nodes.length);
  await checkNoteRootAgreement(cursor, nodes);
}

export async function checkNoteRootAgreement(
  cursor: ScanCursor,
  nodes: readonly { client: ScanCommitmentSource }[],
  waiting: Waiting = { waitMs: NOTE_ROOT_WAIT_MS, pollMs: NOTE_ROOT_POLL_MS },
): Promise<void> {
  const height = cursor.nextHeight - 1;
  const recorded = cursor.recentBlocks.find((block) => block.height === height);
  if (cursor.noteTree === null || recorded === undefined || nodes.length === 0) {
    throw codedError('TRANSFER_NOTES_CHANGED', 'the local note tree is unavailable');
  }
  const walletBrowser = await loadWalletBrowser();
  const noteRoot = await walletBrowser.walletNoteTreeRoot(walletBrowser.createWalletNoteTree(cursor.noteTree as never));
  const local = { hash: recorded.hash, noteRoot, scanAcc: recorded.scanAcc };
  const answers = await Promise.all(nodes.map((node) => blockRootAt(node.client, height, waiting)));
  const matching = answers.filter((answer) => answer !== null && sameBlock(answer, local)).length;
  const differing = answers.some((answer) => answer !== null && !sameBlock(answer, local));
  if (differing || matching * 3 < nodes.length * 2) {
    throw codedError('NOTE_ROOT_NOT_AGREED', `${matching} of ${nodes.length} nodes report the note tree root`);
  }
}

// The roots other nodes confirmed for a wallet scan, by node, height, hash and root, so a refresh that scanned nothing
// new asks no node again. Oldest first; at most MAX_CONFIRMED_SCAN_ROOTS are kept.
const MAX_CONFIRMED_SCAN_ROOTS = 64;
const confirmedScanRoots = new Set<string>();

function rememberConfirmedScanRoot(key: string): void {
  confirmedScanRoots.add(key);
  while (confirmedScanRoots.size > MAX_CONFIRMED_SCAN_ROOTS) {
    confirmedScanRoots.delete(confirmedScanRoots.values().next().value as string);
  }
}

// 'confirmed': every other agreeing node reported the local tree's hash and noteRoot for the scan's last block (or
// there is no other). 'unchecked': at least one did not answer, could only be compared more than a block below the
// scan's last one (it lags, so the blocks above are one node's alone: Fable review 2026-11-29 M-A), or lags past the
// cursor's window; the balance is then one node's, as when only one node answers the full check. 'behind' (seventeenth
// review M-3): every other node agreed, but one of them only a block below the scan's last block, as for a moment
// after each new block. The balance is not shown as one node's; the cursor is not confirmed, so a spend or MINT scans
// once more first (node-wallet-balance.ts readNodeWalletSpendState).
export type ScanRootCheck = 'confirmed' | 'behind' | 'unchecked';
export type ScanRootNode = { url: string; client: ScanCommitmentSource; height: number };
// Fable L-3 on scan v2: scanAcc does not cover where a node's scan ends, so a node can stop a scan early at a height
// where everything agrees. A scan more than this below another node's full-check height is unchecked.
const SCAN_HEIGHT_MARGIN = 1;

// The latest block the cursor recorded at or below `height`: a node's scan skips heights without a record (validator
// node-api/views.mjs notesScanView), so the exact height may have none (Fable review 2026-11-29 L-1).
function recordedBlockAtOrBelow(cursor: ScanCursor, height: number) {
  let found: ScanCursor['recentBlocks'][number] | undefined;
  for (const block of cursor.recentBlocks) {
    if (block.height <= height && (found === undefined || block.height > found.height)) found = block;
  }
  return found;
}

// After a wallet scan of one node: each other agreeing node is asked once, without waiting, for the latest recorded
// block at or below the lower of the scan's last height and the height it reported in the full check, and the local
// tree's root after that block (the cursor's recentBlocks) is compared with its answer. A different hash or root
// throws NOTE_ROOT_NOT_AGREED, the rule a spend applies to an answer that differs. The noteRoot covers the note tree's
// leaves only, not the spent nullifiers: a node could still hide a spend from this check (mainnet checklist, Fable
// review 2026-11-29 M2).
export async function checkScanRoot(cursor: ScanCursor, others: readonly ScanRootNode[]): Promise<ScanRootCheck> {
  // M13 round 3: with no other node to ask, a build configured with two or more nodes has the scan of one node only.
  if (others.length === 0 && secondNodeRequired()) return 'unchecked';
  const lastHeight = cursor.nextHeight - 1;
  let unchecked = false;
  let behind = false;
  await Promise.all(others.map(async (node) => {
    const local = recordedBlockAtOrBelow(cursor, Math.min(lastHeight, node.height));
    if (local?.noteRoot === undefined) {
      unchecked = true;
      return;
    }
    // Without the cursor's scanAcc the comparison covers the leaves only.
    if (local.scanAcc === undefined || lastHeight < node.height - SCAN_HEIGHT_MARGIN
      || node.height < lastHeight - SCAN_HEIGHT_MARGIN) {
      unchecked = true;
    }
    if (local.height < lastHeight) behind = true;
    const key = `${node.url}:${local.height}:${local.hash}:${local.noteRoot}:${local.scanAcc ?? ''}`;
    if (confirmedScanRoots.has(key)) return;
    const answer = await blockRootAt(node.client, local.height, { waitMs: 0, pollMs: 1 });
    if (answer === null) {
      unchecked = true;
      return;
    }
    if (!sameBlock(answer, { hash: local.hash, noteRoot: local.noteRoot, scanAcc: local.scanAcc })) {
      throw codedError('NOTE_ROOT_NOT_AGREED', 'another node reports a different note tree root');
    }
    rememberConfirmedScanRoot(key);
  }));
  return unchecked ? 'unchecked' : behind ? 'behind' : 'confirmed';
}
