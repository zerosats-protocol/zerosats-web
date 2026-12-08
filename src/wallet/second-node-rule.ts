// CTO 2026-11-30 (scan v2, decision 2): a build configured with two or more nodes does not spend or MINT on one
// node's word, also when its pool has shrunk to one node (mainnet checklist M3). A build configured with a single node
// (regtest, a wallet pointed at its own node) is not held back.
import { NODE_URLS } from '../build-mode';
import { recentFullCheckAgreeing } from '../api/node-data-source';

export function secondNodeRequired(): boolean {
  return NODE_URLS.length >= 2;
}

// Scan v2, item 7: in such a build a spend or MINT needs at least two agreeing nodes in the full check and a scan
// another node confirmed (cursor.rootConfirmed); otherwise SINGLE_NODE_SPEND_BLOCKED. The balance is still shown,
// marked as one node's.
export function requireSecondNode(cursor: { rootConfirmed?: boolean }, agreeingNodes: number): void {
  if (!secondNodeRequired()) return;
  if (agreeingNodes < 2 || cursor.rootConfirmed !== true) {
    throw Object.assign(new Error('one node alone cannot confirm this wallet\'s state'),
      { code: 'SINGLE_NODE_SPEND_BLOCKED' });
  }
}

// Seventeenth review M-1: a BUY pays bitcoin to the seller of a lot the nodes proved, and one node alone could prove a
// lot that does not exist; so in such a build a BUY also needs two agreeing nodes in its full check. It spends no
// notes, so the wallet scan need not be confirmed for it. (A voucher purchase takes its key index from the scan, as a
// MINT does, and applies requireSecondNode.) CANCEL, CLAIM, UNSTAKE and a referrer registration are not held back.
export function requireSecondAgreeingNode(agreeingNodes: number): void {
  requireSecondNode({ rootConfirmed: true }, agreeingNodes);
}

// Next-version item 2 and nineteenth review L-4: a full check waits up to FULL_CHECK_GRACE_MS for a node that hangs,
// for /status and again for /digests, so a spend refused for want of a second node was refused only after 20 to 25 s,
// with the page already showing the proof step, and every retry waited again. Where a full check that ended less than
// RECENT_FULL_CHECK_MS ago (the balance refresh runs one every 15 s) found fewer than two agreeing nodes, a spend or
// MINT is refused at once, before anything is proved. Otherwise it goes on to its own full check, which decides.
export const RECENT_FULL_CHECK_MS = 30_000;

export function refuseSpendWithoutRecentSecondNode(): void {
  if (!secondNodeRequired()) return;
  const agreeing = recentFullCheckAgreeing(RECENT_FULL_CHECK_MS);
  if (agreeing !== undefined && agreeing < 2) {
    throw Object.assign(new Error(`the latest node check found ${agreeing} agreeing node(s)`),
      { code: 'SINGLE_NODE_SPEND_BLOCKED' });
  }
}
