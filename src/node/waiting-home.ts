import { mintParameters } from './network-params';
import type { NodeSnapshot } from './snapshot-types';
import { TOTAL_SUPPLY_ZSAT } from '../validator/pending-exports';

// What the page knows while every node is caught up with Bitcoin and waits for the mint start: the nodes' chain tip and
// how many nodes answered. Nothing else about the chain exists yet.
export interface WaitingNodes {
  tipHeight: number;
  nodeCount: number;
}

// The snapshot the homepage draws while nodes wait: the real tip and node count, and no demo values. Every other
// field is zero, null or false, so nothing in it can pass for chain data.
export function waitingHomeSnapshot(base: NodeSnapshot, waiting: WaitingNodes): NodeSnapshot {
  return {
    ...base,
    mintedShares: 0,
    totalShares: mintParameters().totalShares,
    nodeCount: waiting.nodeCount,
    observerNodeCount: waiting.nodeCount,
    stakedNodeCount: 0,
    mintStartHeight: null,
    mintCloseHeight: null,
    marketOpenHeight: 0,
    marketBlocksUntilOpen: null,
    marketCandidateSinceHeight: null,
    marketOpened: false,
    nodeStage: 'mint',
    nodeMetricsAvailable: false,
    height: waiting.tipHeight,
  };
}

// The static facts of the mint, from the validator's parameters: the number of stages, the first stage's price and the
// total supply. They stand in for the live stage, price and sold figures that do not exist before the start.
export function waitingScheduleValues(): { stages: string; price: string; supply: string } {
  const { stageUnitPricesSatsPerZsat } = mintParameters();
  return {
    stages: String(stageUnitPricesSatsPerZsat.length),
    price: String(stageUnitPricesSatsPerZsat[0]),
    supply: Number(TOTAL_SUPPLY_ZSAT).toLocaleString('en'),
  };
}
