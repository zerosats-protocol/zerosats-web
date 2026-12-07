import { getAgreeingNodesForWallet, isNodeDataSource } from '../api/node-data-source';
import { ACTIVE_NETWORK } from '../node/network';
import { readPendingPresigns, statusLots, type PendingPresigns } from './anchor-presigns';
import { missingOnNode, startPresignDelivery } from './anchor-presign-delivery';
import { getActiveDerivedWallet } from './key-derivation';

export type NodeStatusView = { nodeUrl: string; statusView: Record<string, unknown> };
// The agreeing nodes' /status-view, the configured nodes that gave none (silent, or not agreeing), and how many nodes
// are configured.
export type PresignStatus = {
  nodeUrls: string[]; nodeStatuses: NodeStatusView[]; silentNodeUrls: string[]; configuredCount: number;
};

// One /status-view per agreeing node. A node that does not answer is left out instead of failing the whole read
// (Fable fourth review 2026-11-29 L-3); with no node answering the read fails.
export async function readPresignStatus(): Promise<PresignStatus> {
  const agreeing = await getAgreeingNodesForWallet();
  const answers = await Promise.allSettled(agreeing.nodes.map(async (node) => ({
    nodeUrl: node.client.url,
    statusView: await node.client.statusViewRaw(),
  })));
  const nodeStatuses = answers.flatMap((answer) => answer.status === 'fulfilled' ? [answer.value] : []);
  if (nodeStatuses.length === 0) throw new Error('no agreeing node answered /status-view');
  const answered = new Set(nodeStatuses.map((node) => node.nodeUrl));
  return { nodeUrls: agreeing.nodes.map((node) => node.client.url), nodeStatuses,
    silentNodeUrls: agreeing.configuredUrls.filter((url) => !answered.has(url)),
    configuredCount: agreeing.configuredCount };
}

// Starts uploading this browser's queued presignatures to the answering nodes that lack them, from `status` when the
// caller already read it. `uploads` counts the presignatures (lot and node) this round uploads, 0 when there is
// nothing to upload, for the retry button to say so (L-4); `delivery` ends with the upload round.
export type PresignRound = { uploads: number; delivery: Promise<void> };

export async function resumePresignDelivery(status?: PresignStatus): Promise<PresignRound> {
  const none = { uploads: 0, delivery: Promise.resolve() };
  if (!isNodeDataSource) return none;
  const derived = getActiveDerivedWallet();
  if (!derived) return none;
  const identity = { ownerPk: derived.ownerPk };
  const pending = await readPendingPresigns(ACTIVE_NETWORK, identity);
  if (pending.length === 0) return none;
  const { nodeUrls, nodeStatuses, configuredCount } = status ?? await readPresignStatus();
  const delivery = startPresignDelivery({ network: ACTIVE_NETWORK, identity, nodeUrls, configuredCount, nodeStatuses });
  const uploads = nodeStatuses.reduce((total, node) => {
    const lots = { nodeUrl: node.nodeUrl, lots: statusLots(node.statusView) };
    return total + pending.reduce((count, listing) => count + missingOnNode(listing, lots).length, 0);
  }, 0);
  return { uploads, delivery };
}

// The queued lots some answering node lacks and still takes: what a Retry would upload.
export function uploadableLots(pending: readonly PendingPresigns[], nodeStatuses: readonly NodeStatusView[]):
  Record<string, boolean> {
  const nodes = nodeStatuses.map((node) => ({ nodeUrl: node.nodeUrl, lots: statusLots(node.statusView) }));
  return Object.fromEntries(pending.flatMap((listing) => nodes.flatMap((node) => missingOnNode(listing, node))
    .map((presign) => [`${listing.revealTxid}:${presign.lotIndex}`, true])));
}
