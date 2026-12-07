import type { NetworkStage, NodeSnapshot } from '../node/snapshot-types';
import { getMintPricing } from '../mint/pricing';
import { marketParameters } from '../node/network-params';
import { REFERRAL_REWARD_ATOMIC_PER_SHARE } from 'zerosats-validator/consensus/params';

const totalMintShares = getMintPricing(0, 0).totalShares;
// A mint in progress: two fifths of the network's shares sold.
const DEMO_MINTED_SHARES = Math.floor(totalMintShares * 2 / 5);
const DEMO_REFERRED_SHARES = 2n;
const minimumNodes = marketParameters().minimumNodes;
const mockReferral: NodeSnapshot['referral'] = {
  eligible: true,
  referralCode: 'demo-tx-7f3a',
  boundAddresses: 8,
  earnedSats: '284000',
  mintedRewardAtomic: (DEMO_REFERRED_SHARES * REFERRAL_REWARD_ATOMIC_PER_SHARE).toString(),
  referredVolumeSats: '5680000',
  entries: [
    { id: 'demo-001', description: 'Market purchase', amountSats: '120000' },
    { id: 'demo-002', description: 'Market purchase', amountSats: '164000' },
  ],
};

const mockNode: NodeSnapshot['node'] = {
  online: true,
  statusRoot: '8a4d…c921',
  matchingNodes: 21,
  stakedAtomic: '12500000000000',
  earnedSats: '391000',
  trades: 36,
  networkNodes: 24,
  signatureRecords: [
    { height: 840_288, statusRoot: 'b176…f045', nodeCount: 20 },
    { height: 840_144, statusRoot: 'c08e…41ad', nodeCount: 19 },
  ],
};

export const mockSnapshots: Record<NetworkStage, NodeSnapshot> = {
  mint: makeSnapshot(DEMO_MINTED_SHARES, 12, 0, 840_000, 840_000, null, false, 840_120),
  premarket: makeSnapshot(totalMintShares, 12, minimumNodes - 1,
    840_000, 840_200, 840_200, false, 840_280),
  market: {
    ...makeSnapshot(totalMintShares, 12, minimumNodes,
      840_000, 840_200, 840_200, true, 840_344),
    priceDownTicksRemaining: 2,
    nextPriceDownAllowedHeight: 840_344,
  },
};

function makeSnapshot(
  mintedShares: number,
  observerNodeCount: number,
  stakedNodeCount: number,
  mintStartHeight: number,
  marketOpenHeight: number,
  marketCandidateSinceHeight: number | null,
  marketOpened: boolean,
  height: number,
): NodeSnapshot {
  return {
    mintedShares,
    totalShares: totalMintShares,
    observerNodeCount,
    stakedNodeCount,
    nodeCount: observerNodeCount + stakedNodeCount,
    mintStartHeight,
    mintCloseHeight: marketOpenHeight,
    marketOpenHeight,
    marketCandidateSinceHeight,
    marketOpened,
    height,
    feeRateSatPerVb: 2,
    feeRateSource: 'mock',
    referral: mockReferral,
    node: mockNode,
  };
}
