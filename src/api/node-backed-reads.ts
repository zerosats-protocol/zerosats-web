import { mintReferralModeOf } from '../mint/referral-mode';
import { mintParameters, mintStartHeight } from '../node/network-params';
import { BUILDER_FEE_TARGET, NodeApiError } from './node-client';
import type { MintStageView, NodeFees, StatusView } from './node-client';
import { readNodeView } from './node-data-source';
import type { NodeSnapshot } from '../node/snapshot-types';
import { ACTIVE_NETWORK } from '../node/network';

type NodeRecord = Record<string, unknown>;
const emptyReferral: NodeSnapshot['referral'] = {
  eligible: false,
  referralCode: '',
  boundAddresses: 0,
  earnedSats: '0',
  mintedRewardAtomic: '0',
  referredVolumeSats: '0',
  entries: [],
};

export async function getNodeSnapshot(): Promise<NodeSnapshot> {
  const [status, mint, fees] = await Promise.all([
    readNodeView((client) => client.status()),
    readNodeView((client) => client.mintStage()),
    readNodeView((client) => client.fees()),
  ]);
  return projectNodeSnapshot(status, mint, fees);
}

export function projectNodeSnapshot(
  status: StatusView,
  mint: MintStageView,
  fees: NodeFees,
  network = ACTIVE_NETWORK,
): NodeSnapshot {
  const market = status.market;
  const height = status.height;
  const openedAtHeight = numericOrNull(market?.openedAtHeight);
  const candidateHeight = numericOrNull(market?.candidateSinceHeight);
  return {
    mintedShares: Number(mint.soldShares),
    totalShares: mintParameters(network).totalShares,
    mintReferralMode: mintReferralModeOf(mint, network),
    mintStages: mint.stages,
    // The rate the builders pay (BUILDER_FEE_TARGET), so the page's fee estimate matches the transaction.
    feeRateSatPerVb: fees.targets[BUILDER_FEE_TARGET].feeRateSatPerVb,
    feeRateSource: 'node',
    // Node and opening counts come from the node's /status.stats (validator 08h step 1).
    nodeCount: status.stats.validNodeCount,
    // /status exposes valid/staked node counts, not observer-node counts.
    observerNodeCount: null,
    stakedNodeCount: status.stats.validNodeCount,
    mintStartHeight: status.stats.mintStartHeight ?? mintStartHeight(network),
    mintCloseHeight: numericOrNull(mint.mintCloseHeight),
    marketOpenHeight: openedAtHeight ?? status.stats.marketOpenHeight ?? height,
    marketBlocksUntilOpen: status.stats.blocksUntilMarketOpen,
    marketCandidateSinceHeight: candidateHeight,
    marketOpened: market?.open === true,
    nodeStage: deriveNodeStage(height, market as NodeRecord | null, numericOrNull(mint.mintCloseHeight)),
    upgrade: status.upgrade ?? null,
    nodeMetricsAvailable: false,
    height,
    referral: emptyReferral,
    node: {
      online: status.syncStoppedAtHeight === null,
      statusRoot: status.stateRoot,
      matchingNodes: 0,
      stakedAtomic: '0',
      earnedSats: '0',
      trades: 0,
      networkNodes: 0,
      signatureRecords: [],
    },
  };
}

export function assertNodeReadOnly(): never {
  throw new NodeApiError('READ_ONLY', 'node API supports reads and raw transaction relay only');
}

export function numericOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
}

function deriveNodeStage(
  height: number,
  market: NodeRecord | null,
  mintCloseHeight: number | null,
): 'mint' | 'premarket' | 'market' {
  const openedAtHeight = numericOrNull(market?.openedAtHeight);
  const opensAtHeight = numericOrNull(market?.opensAtHeight);
  if (market?.open === true || (opensAtHeight !== null && height >= opensAtHeight)) return 'market';
  if (mintCloseHeight !== null && height >= mintCloseHeight) return 'premarket';
  if (openedAtHeight !== null) return 'market';
  return 'mint';
}
