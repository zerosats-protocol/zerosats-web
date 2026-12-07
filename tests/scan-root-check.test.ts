import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import { NodeApiError } from '../src/api/node-client-errors';
import { NodeRefundNotes } from '../src/components/NodeRefundNotes';
import { UnrecognizedCommitmentWarning } from '../src/components/UnrecognizedCommitmentWarning';
import { checkScanRoot } from '../src/wallet/agreed-note-root';
import { emptyScanCursor, type ScanCursor } from '../src/wallet/scan-cursor';

// The comparison itself (node-wallet-balance-root-check.test.ts runs it inside a real scan): which block, which root,
// how often a node is asked, and what the wallet pages say.
const cursor: ScanCursor = { ...emptyScanCursor(), nextHeight: 11, noteTree: null, recentBlocks: [
  { height: 9, hash: 'h9', noteRoot: 'r9', scanAcc: 's9' }, { height: 10, hash: 'h10', noteRoot: 'r10', scanAcc: 's10' }] };

type Commitment = { hash: string; noteRoot: string; scanAcc?: string };
let count = 0;
// A node at full-check height `height` whose scan commitment for each block is `answer(height asked)`.
function node(height: number, answer: (asked: number) => Commitment | 'offline') {
  const asked: number[] = [];
  count += 1;
  return { asked, url: `https://n${count}.test`, height, client: { get: async (path: string) => {
    const at = Number(/^\/notes\/scan-commitment\/(\d+)$/.exec(path)![1]);
    asked.push(at);
    const reply = answer(at);
    if (reply === 'offline') throw new NodeApiError('OFFLINE', 'node is offline');
    return { version: 1, height: at, stateRoot: 'cd'.repeat(32), ...reply };
  } } };
}
const honest = (height: number) => ({ hash: `h${height}`, noteRoot: `r${height}`, scanAcc: `s${height}` });

describe('checkScanRoot', () => {
  // Seventeenth review M-3: a node one block behind, as for a moment after every block, is 'behind', not 'unchecked':
  // the balance is not shown as one node's, but the cursor is not confirmed either (a spend scans once more).
  it('compares a lagging node at its own height, but leaves the blocks above it unconfirmed (M-A)', async () => {
    const lagging = node(9, honest);
    await expect(checkScanRoot(cursor, [lagging])).resolves.toBe('behind');
    expect(lagging.asked).toEqual([9]);
    const twoBehind = node(8, honest);
    await expect(checkScanRoot(cursor, [twoBehind])).resolves.toBe('unchecked');
    await expect(checkScanRoot(cursor, [node(10, honest), node(9, honest)])).resolves.toBe('behind');
    await expect(checkScanRoot(cursor, [node(8, honest), node(9, honest)])).resolves.toBe('unchecked');
    await expect(checkScanRoot(cursor, [node(9, () => ({ hash: 'h9', noteRoot: 'forged' }))]))
      .rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
  });

  it('compares at the latest recorded block at or below that height, a scan skipping empty heights', async () => {
    const gapped: ScanCursor = { ...cursor, recentBlocks: [{ height: 5, hash: 'h5', noteRoot: 'r5' },
      { height: 10, hash: 'h10', noteRoot: 'r10' }] };
    const lagging = node(8, honest);
    await expect(checkScanRoot(gapped, [lagging])).resolves.toBe('unchecked');
    expect(lagging.asked).toEqual([5]);
  });

  // Scan v2: the commitment's scanAcc covers every block replayed, nullifiers included.
  it('is confirmed when another node commits to the same block, roots and scanAcc', async () => {
    await expect(checkScanRoot(cursor, [node(10, honest)])).resolves.toBe('confirmed');
    await expect(checkScanRoot(cursor, [node(10, (height) => ({ ...honest(height), scanAcc: 'forged' }))]))
      .rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
  });

  it('leaves the scan unchecked where the cursor does not know the scanAcc', async () => {
    const withoutScanAcc: ScanCursor = { ...cursor, recentBlocks: cursor.recentBlocks.map(({ scanAcc: _acc, ...block }) =>
      block) };
    await expect(checkScanRoot(withoutScanAcc, [node(10, honest)])).resolves.toBe('unchecked');
  });

  // Fable L-3 on scan v2: scanAcc does not cover where a node's scan ended, so the height is compared.
  it('leaves a scan more than one block below another node\'s height unchecked', async () => {
    await expect(checkScanRoot(cursor, [node(11, honest)])).resolves.toBe('confirmed');
    await expect(checkScanRoot(cursor, [node(12, honest)])).resolves.toBe('unchecked');
  });

  it('is unchecked when a node does not answer, or lags past the blocks the cursor keeps', async () => {
    await expect(checkScanRoot(cursor, [node(10, () => 'offline')])).resolves.toBe('unchecked');
    const farBehind = node(3, honest);
    await expect(checkScanRoot(cursor, [farBehind])).resolves.toBe('unchecked');
    expect(farBehind.asked).toEqual([]);
  });

  it('stops on another root or hash, and is confirmed with no other node', async () => {
    await expect(checkScanRoot(cursor, [node(10, () => ({ hash: 'h10', noteRoot: 'other' }))]))
      .rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
    await expect(checkScanRoot(cursor, [node(10, () => ({ hash: 'other', noteRoot: 'r10' }))]))
      .rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
    await expect(checkScanRoot(cursor, [])).resolves.toBe('confirmed');
  });

  it('remembers at most 64 confirmed roots, dropping the oldest', async () => {
    const first = node(10, honest);
    await checkScanRoot(cursor, [first]);
    await checkScanRoot(cursor, [first]);
    expect(first.asked).toEqual([10]);
    for (let index = 0; index < 64; index += 1) await checkScanRoot(cursor, [node(10, honest)]);
    await checkScanRoot(cursor, [first]);
    expect(first.asked).toEqual([10, 10]);
  });
});

describe('what the wallet page says', () => {
  const t = (key: string) => key;
  it('names a disagreement of the nodes instead of a failed scan', () => {
    const shown = UnrecognizedCommitmentWarning({ scanFailed: true, nodesDisagree: true, count: 0, translate: t }) as
      VNode;
    const lines = (shown.props.children as Array<VNode | false>).filter(Boolean) as VNode[];
    expect(lines.map((line) => line.props.children)).toEqual(['errors.nodesDisagree']);
  });

  it('says when the balance is one node\'s alone', () => {
    const notes = NodeRefundNotes({ balance: { availableZsat: 1n, pendingZsat: 0n, voucherCount: 0n,
      scanRootUnchecked: true }, locale: 'en', t }) as VNode;
    const lines = (notes.props.children as Array<VNode | false>).filter(Boolean) as VNode[];
    expect(lines.map((line) => line.props.children)).toEqual(['wallet.balanceOneNode']);
  });
});
