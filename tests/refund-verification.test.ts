import { describe, expect, it } from 'vitest';
import {
  appendWalletNoteTreeBlock,
  createWalletNoteTree,
  walletNoteTreePath,
  walletNoteTreeRoot,
} from 'zerosats-validator/wallet-browser';
import { verifyRefundCommitment } from '../src/wallet/refund-verification';
import { noteTreeRoot } from './helpers/note-tree-root';

const REFUND = '111';
const FABRICATED = '999';

// A local tree of one block holding the refund leaf and a stranger's leaf; the refund is tracked.
async function localTree() {
  const tree = createWalletNoteTree();
  await appendWalletNoteTreeBlock(tree, { height: 1, firstLeafIndex: 0, leafCount: 2, leaves: [REFUND, '222'],
    noteRoot: await noteTreeRoot([REFUND, '222']) }, { track: new Set([REFUND]) });
  return tree;
}

describe('refund notes need the local note tree', () => {
  it('verifies a refund the local tree holds, with the number of agreeing nodes', async () => {
    const tree = await localTree();
    const context = { notePath: (commitment: string) => walletNoteTreePath(tree, commitment), nodesDisagree: false };
    expect(await verifyRefundCommitment(REFUND, { ...context, agreeingNodes: 1 }))
      .toEqual({ status: 'verified', confirmingNodes: 1 });
    expect(await verifyRefundCommitment(REFUND, { ...context, agreeingNodes: 3 }))
      .toEqual({ status: 'verified', confirmingNodes: 3 });
  });

  it('keeps a fabricated refund that is not a leaf of the local tree pending, even on a single node', async () => {
    const tree = await localTree();
    const context = { notePath: (commitment: string) => walletNoteTreePath(tree, commitment), agreeingNodes: 1,
      nodesDisagree: false };
    expect(await verifyRefundCommitment(FABRICATED, context)).toEqual({ status: 'pending', reason: 'NOT_IN_TREE' });
  });

  it('marks a refund disputed while the nodes disagree on the state root', async () => {
    const tree = await localTree();
    const context = { notePath: (commitment: string) => walletNoteTreePath(tree, commitment), agreeingNodes: 1,
      nodesDisagree: true };
    expect(await verifyRefundCommitment(REFUND, context)).toEqual({ status: 'disputed' });
  });

  it('refuses a block whose leaves do not add up to its noteRoot', async () => {
    const tree = await localTree();
    const root = await walletNoteTreeRoot(tree);
    await expect(appendWalletNoteTreeBlock(tree, { height: 2, firstLeafIndex: 2, leafCount: 1, leaves: ['333'],
      noteRoot: root }, {})).rejects.toMatchObject({ code: 'NOTE_TREE_ROOT_MISMATCH' });
  });
});
