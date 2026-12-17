import { readLaunchPhase } from '../node/launch-phase';
import { mintReferralModeOf } from '../mint/referral-mode';
import { mintParameters, mintStartHeight } from '../node/network-params';
import { NodeApiError } from './node-client';
import type { MintStageView, StatusView } from './node-client';
import { getFeeRateNodes, readNodeView } from './node-data-source';
import { displayFeeRate } from './node-fee-rates';
import type { FeeRate } from '../fees/fee-rate-agreement';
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
  const [status, mint, feeRate] = await Promise.all([
    readNodeView((client) => client.status()),
    readNodeView((client) => client.mintStage()),
    getFeeRateNodes().then(displayFeeRate),
  ]);
  return projectNodeSnapshot(status, mint, feeRate);
}

export function projectNodeSnapshot(
  status: StatusView,
  mint: MintStageView,
  feeRate: FeeRate,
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
    // The rate the builders pay (node-fee-rates.ts), so the page's fee estimate matches the transaction.
    feeRateSatPerVb: feeRate.feeRateSatPerVb,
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
    launchPhase: readLaunchPhase(status.launchPhase),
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
