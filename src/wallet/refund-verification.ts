// A refund note the scanner derives from public refund records could be fabricated by a node, so it counts as
// spendable only when the wallet's own note tree (built from /notes/scan leaves and checked against every block's
// noteRoot) holds its commitment. The wallet never asks a node for one note's path (validator 08w ②).
// - one configured node: spendable, labelled as verified by that one node only;
// - two or more nodes: the nodes must agree on the state root (two thirds, see node-pool.ts); while they disagree,
//   the refund is disputed and not spendable.

export type RefundVerification =
  | { status: 'verified'; confirmingNodes: number }
  | { status: 'pending'; reason: 'NOT_IN_TREE' }
  | { status: 'disputed' };

export type RefundCheckContext = {
  // walletNoteTreePath of the local tree; rejects when the commitment is not a tracked leaf.
  notePath(commitment: string): Promise<unknown>;
  // Nodes that agree on the state root this tree was scanned at, and whether the pool sees disagreement.
  agreeingNodes: number;
  nodesDisagree: boolean;
};

export async function verifyRefundCommitment(
  commitment: string,
  context: RefundCheckContext,
): Promise<RefundVerification> {
  if (context.nodesDisagree) return { status: 'disputed' };
  try {
    await context.notePath(commitment);
  } catch {
    return { status: 'pending', reason: 'NOT_IN_TREE' };
  }
  return { status: 'verified', confirmingNodes: context.agreeingNodes };
}
