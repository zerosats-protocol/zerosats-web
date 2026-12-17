import type { NodeUpgradeView } from '../api/node-upgrade';
import type { LaunchPhaseView } from './launch-phase';
import type { MintReferralMode } from '../mint/referral-mode';

export type NetworkStage = 'mint' | 'premarket' | 'market';

export interface NodeSnapshot {
  nodeStage?: NetworkStage;
  // /status.upgrade of the node the snapshot was read from: null for a node built before rule version 2.
  upgrade?: NodeUpgradeView | null;
  // /status.launchPhase, on a network that launches in two phases (launch-phase.ts).
  launchPhase?: LaunchPhaseView | null;
  nodeMetricsAvailable?: boolean;
  mintedShares: number;
  totalShares: number;
  // The MINT referral mode the node's /mint/stage reports (absent: the network's own; null: a mode this network does
  // not run), and the stage price table it serves: the mint page shows the nodes' table, not one of its own.
  mintReferralMode?: MintReferralMode | null;
  mintStages?: Array<{ stage: number; priceSatsPerZsat: number; priceSatsPerShare: number }>;
  nodeCount: number;
  observerNodeCount: number | null;
  stakedNodeCount: number;
  mintStartHeight: number | null;
  mintCloseHeight: number | null;
  marketOpenHeight: number;
  marketBlocksUntilOpen?: number | null;
  marketCandidateSinceHeight: number | null;
  marketOpened: boolean;
  priceDownTicksRemaining?: number;
  nextPriceDownAllowedHeight?: number;
  height: number;
  feeRateSatPerVb?: number | null;
  feeRateSource?: 'mock' | 'regtest' | 'node' | null;
  referral: ReferralSnapshot;
  node: NodeActivitySnapshot;
}

export interface ReferralSnapshot {
  eligible: boolean;
  referralCode: string;
  boundAddresses: number;
  earnedSats: string;
  mintedRewardAtomic: string;
  referredVolumeSats: string;
  entries: Array<{ id: string; description: string; amountSats: string }>;
}

export interface NodeActivitySnapshot {
  online: boolean;
  statusRoot: string;
  matchingNodes: number;
  stakedAtomic: string;
  earnedSats: string;
  trades: number;
  networkNodes: number;
  signatureRecords: Array<{ height: number; statusRoot: string; nodeCount: number }>;
}
