import {
  ATOMIC_PER_ZSAT,
  GENESIS_RULE_VERSION,
  MIN_ACTIVE_STAKES_FOR_DIVERGENCE_PAUSE,
  ZSAT_PER_SHARE,
} from 'zerosats-validator/consensus/params';
import { getMintPricing, getMintRaisedSats } from '../mint/pricing';
import { getMintProgress } from '../node/mint-progress';
import { isPhaseTwoOpen } from '../node/launch-phase';
import { deriveStage, getMarketOpeningProgress } from '../node/phase';
import type { NodeSnapshot } from '../node/snapshot-types';
import { getMarketOpeningPrice } from '../market/opening-price';
import { getNextPriceEvaluationHeight } from '../market/price-view';
import { ACTIVE_NETWORK } from '../node/network';
import { marketParameters, mintParameters, mintTotalSupplyAtomic } from '../node/network-params';
import type { MockMarketStatusSummary } from './mock-market';
import type { ApiNetworkStatus, DigestConsensusRecord } from './types';

// Example-only network aggregates. Replace them when the real status endpoint is available.
const mockTotalStakedAtomic = 12_500_000_000_000n;
const mockStatusRoot = '8a4d7f21c0e3b695a1d4f8072e9c6b35a0f1d8e4c7b2a9635e0f1c8d4a7b2e69';

export function makeMockNetworkStatus(
  snapshot: NodeSnapshot,
  marketSummary: MockMarketStatusSummary,
  digestConsensusRecord: DigestConsensusRecord,
): ApiNetworkStatus {
  const mintPricing = getMintPricing(snapshot.mintedShares, 0);
  const currentMintPrice = mintPricing.currentStage?.priceSatsPerZsat
    ?? mintPricing.stageView.stages[mintPricing.stageView.stages.length - 1].priceSatsPerZsat;
  const issuedAtomic = BigInt(snapshot.mintedShares) * ZSAT_PER_SHARE * ATOMIC_PER_ZSAT;
  const marketIsOpen = deriveStage(snapshot) === 'market';
  const openingGate = getMarketOpeningProgress(snapshot);
  const phaseTwoOpen = isPhaseTwoOpen(ACTIVE_NETWORK, snapshot.launchPhase);

  return {
    ruleVersion: GENESIS_RULE_VERSION,
    minimumStakeAtomic: marketParameters(ACTIVE_NETWORK).minimumStakeAtomic.toString(),
    bitcoinHeight: snapshot.height,
    stage: deriveStage(snapshot),
    phaseTwoOpen,
    digestConsensusRecord,
    nodeCount: snapshot.nodeCount,
    observerNodeCount: snapshot.observerNodeCount,
    stakedNodeCount: snapshot.stakedNodeCount,
    openingNodeThreshold: phaseTwoOpen ? openingGate.nodeThreshold : null,
    openingWarmupBlocks: marketParameters(ACTIVE_NETWORK).marketWarmupBlocks,
    openingWarmupElapsedBlocks: openingGate.elapsedWarmupBlocks,
    fallbackHeight: openingGate.fallbackHeight,
    totalStakedAtomic: mockTotalStakedAtomic,
    statusRoot: mockStatusRoot,
    matchingNodeCount: snapshot.nodeCount,
    mintedShares: snapshot.mintedShares,
    totalShares: snapshot.totalShares,
    currentMintStage: mintPricing.stageView.currentStage,
    currentMintPriceSatsPerZsat: currentMintPrice,
    mintRemainingBlocks: getMintProgress(snapshot).remainingBlocks,
    raisedSats: getMintRaisedSats(snapshot.mintedShares),
    treasuryAddress: mintParameters(ACTIVE_NETWORK).treasuryAddress,
    marketPriceSatsPerZsat: marketIsOpen ? getMarketOpeningPrice(snapshot.mintedShares) : null,
    nextPriceEvaluationHeight: getNextPriceEvaluationHeight(snapshot.height),
    recentTrades: marketSummary.recentTrades,
    volume24hSats: marketSummary.volume24hSats,
    cumulativeBurnAtomic: marketSummary.cumulativeBurnAtomic,
    totalSupplyAtomic: mintTotalSupplyAtomic(),
    issuedAtomic,
  };
}

export function makeMockDigestConsensusRecord(
  divergenceActive: boolean,
  height: number,
): DigestConsensusRecord {
  return {
    status: divergenceActive ? 'DIVERGED' : 'CONSENSUS',
    activeStakeCount: MIN_ACTIVE_STAKES_FOR_DIVERGENCE_PAUSE,
    height,
    computedStateRoot: '00'.repeat(32),
    digests: divergenceActive ? [{ height, stateRoot: '11'.repeat(32) }] : [],
  };
}
