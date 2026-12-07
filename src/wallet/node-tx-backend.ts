// The TxBackend of a nodes-mode transaction: the nodes that agree on the chain state, and the connected extension.
import { getAgreeingNodesForWallet } from '../api/node-data-source';
import { NodeApiError } from '../api/node-client';
import { ACTIVE_NETWORK } from '../node/network';
import { getNodeWallet } from './node-wallet';
import { NodeTxBackend } from './tx-backend';
import {
  checkPayloadRules,
  nodeAgreement,
  type AgreedRuleState,
  type PayloadOperation,
} from './payload-rule-version';

async function agreeingBackend() {
  const wallet = getNodeWallet();
  if (!wallet) throw new NodeApiError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  const { nodes, writesPaused, answeredCount } = await getAgreeingNodesForWallet();
  // Nodes disagree on the chain state: nothing is signed until they agree.
  if (writesPaused) throw new NodeApiError('NODE_DISAGREEMENT', 'nodes disagree on the chain state');
  const backend = new NodeTxBackend({
    network: ACTIVE_NETWORK,
    nodes: nodes.map((node) => node.client),
    // The builders refuse a trade on it as this page does (checkPayloadRules), so both say no for the same reason.
    agreement: nodeAgreement(answeredCount, nodes.length),
    wallet: wallet.adapter,
    account: wallet.account,
  });
  return { backend, nodes, answeredCount };
}

export async function nodeTxBackend(): Promise<NodeTxBackend> {
  return (await agreeingBackend()).backend;
}

// The backend for building a payload: the agreeing nodes' rule state is checked first (payload-rule-version.ts), and
// a LIST, BUY or TRANSFER is refused while a rule upgrade holds trading back. Call it for each payload, right before
// building it, so a flow of several transactions picks up a version that changed in between.
// agreeingNodes: how many nodes the backend's own full check found agreeing, the count the second-node rule takes
// (nineteenth review L-3: a separate check could find another count than the one the status view comes from).
export async function nodeWriteBackend(
  operation: PayloadOperation,
): Promise<{ backend: NodeTxBackend; rules: AgreedRuleState; agreeingNodes: number }> {
  const { backend, nodes, answeredCount } = await agreeingBackend();
  return { backend, rules: checkPayloadRules(nodes, operation, answeredCount), agreeingNodes: nodes.length };
}
