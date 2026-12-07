import { marketOpenStatus, marketParameters, mintParameters } from './network-params';
import type { NetworkStage, NodeSnapshot } from './snapshot-types';

const MARKET_WARMUP_BLOCKS = marketParameters().marketWarmupBlocks;

type MarketOpeningSnapshot = Pick<NodeSnapshot,
  'marketOpenHeight' | 'marketCandidateSinceHeight' | 'marketOpened'
  | 'stakedNodeCount' | 'mintCloseHeight' | 'height'>;

export function getMarketOpeningStatus(snapshot: MarketOpeningSnapshot) {
  const record = {
    marketOpenedAtHeight: snapshot.marketOpened ? snapshot.marketOpenHeight : null,
    marketCandidateSinceHeight: snapshot.marketCandidateSinceHeight,
    validNodeCount: snapshot.stakedNodeCount,
    mintCloseHeight: snapshot.mintCloseHeight,
  };
  return marketOpenStatus(record, snapshot.height);
}

export function getMarketOpeningProgress(snapshot: MarketOpeningSnapshot) {
  const status = getMarketOpeningStatus(snapshot);
  const warmupStartHeight = status.opensAtHeight === null
    ? snapshot.height
    : status.opensAtHeight - MARKET_WARMUP_BLOCKS;
  return {
    fallbackActive: status.fallbackActive,
    fallbackHeight: status.fallbackHeight ?? snapshot.mintCloseHeight ?? snapshot.height,
    nodeThreshold: status.requiredNodes,
    elapsedWarmupBlocks: Math.min(MARKET_WARMUP_BLOCKS, Math.max(0, snapshot.height - warmupStartHeight)),
    nodeThresholdMet: status.validNodeCount >= status.requiredNodes,
    warmupMet: status.open || (status.opensAtHeight !== null && snapshot.height >= status.opensAtHeight),
  };
}

export function deriveStage(snapshot: Pick<NodeSnapshot,
  'mintedShares' | 'totalShares' | 'mintStartHeight' | 'marketOpenHeight' | 'marketOpened'
  | 'marketCandidateSinceHeight' | 'stakedNodeCount' | 'mintCloseHeight' | 'height'>
  & Pick<NodeSnapshot, 'nodeStage'>): NetworkStage {
  if (snapshot.nodeStage) return snapshot.nodeStage;
  const soldOut = snapshot.mintedShares >= snapshot.totalShares;
  const timeLimitReached = snapshot.mintStartHeight !== null
    && snapshot.height >= snapshot.mintStartHeight + mintParameters().durationBlocks;
  if (!soldOut && !timeLimitReached) return 'mint';
  const openingStatus = getMarketOpeningStatus(snapshot);
  const marketOpen = openingStatus.open
    || (openingStatus.opensAtHeight !== null && snapshot.height >= openingStatus.opensAtHeight);
  return marketOpen ? 'market' : 'premarket';
}
