import { describe, expect, it } from 'vitest';
import { projectNodeSnapshot } from '../src/api/node-backed-reads';
import type { MarketOpenView, MintStageView, StatusView } from '../src/api/node-client';
import * as params from 'zerosats-validator/consensus/params';
import { mintParameters } from '../src/node/network-params';

const mintView: MintStageView = {
  height: 100,
  mintSoldAtomic: '1000000',
  soldShares: 1,
  mintCloseHeight: 120,
  currentStage: 1,
  soldInCurrentStage: 1,
  totalSold: 1,
  stages: params.CONSENSUS_MINT_ECONOMICS.stageUnitPricesSatsPerZsat.map((price, index) => ({
    stage: index + 1,
    priceSatsPerZsat: price,
    priceSatsPerShare: price * Number(params.ZSAT_PER_SHARE),
  })),
};

function statusView(height: number, market: MarketOpenView | null): StatusView {
  return {
    network: 'regtest',
    height,
    ruleVersion: 1,
    stateRoot: 'a'.repeat(64),
    market,
    protocol: {},
    stats: {
      mintStartHeight: 104,
      validNodeCount: market?.validNodeCount ?? 0,
      marketOpenHeight: market?.opensAtHeight ?? null,
      blocksUntilMarketOpen: market?.opensAtHeight === null || market?.opensAtHeight === undefined
        ? null
        : Math.max(0, market.opensAtHeight - height),
    },
    syncStoppedAtHeight: null,
  };
}

const nodeFees = {
  targets: {
    '1': { feeRateSatPerVb: 9, estimated: true },
    '3': { feeRateSatPerVb: 4, estimated: true },
    '6': { feeRateSatPerVb: 2, estimated: false },
  },
} as const;

describe('node snapshot projection', () => {
  it('uses the chain height, mint close height, and market opening fields', () => {
    const snapshot = projectNodeSnapshot(statusView(121, {
      open: false,
      openedAtHeight: null,
      validNodeCount: 2,
      requiredNodes: 3,
      fallbackActive: false,
      fallbackHeight: 140,
      candidateSinceHeight: 118,
      opensAtHeight: 130,
    }), mintView, nodeFees);
    expect(snapshot.height).toBe(121);
    expect(snapshot.mintCloseHeight).toBe(120);
    expect(snapshot.marketCandidateSinceHeight).toBe(118);
    expect(snapshot.marketOpened).toBe(false);
    expect(snapshot.nodeStage).toBe('premarket');
    expect(snapshot.nodeMetricsAvailable).toBe(false);
    expect(snapshot.mintStartHeight).toBe(104);
    expect(snapshot.stakedNodeCount).toBe(2);
    expect(snapshot.marketOpenHeight).toBe(130);
    // The three-block rate the builders pay, and this network's share total from validator mint parameters.
    expect(snapshot.feeRateSatPerVb).toBe(4);
    expect(snapshot.feeRateSource).toBe('node');
    expect(snapshot.totalShares).toBe(mintParameters().totalShares);
  });

  it('reports market stage when the node status says the market is open', () => {
    const snapshot = projectNodeSnapshot(statusView(140, {
      open: true,
      openedAtHeight: 130,
      validNodeCount: 3,
      requiredNodes: 3,
      fallbackActive: false,
      fallbackHeight: 140,
      candidateSinceHeight: 118,
      opensAtHeight: 130,
    }), mintView, nodeFees);
    expect(snapshot.nodeStage).toBe('market');
    expect(snapshot.marketOpenHeight).toBe(130);
  });

  it('preserves an unannounced start height as null', () => {
    const status = statusView(121, null);
    status.stats.mintStartHeight = null;
    expect(projectNodeSnapshot(status, mintView, nodeFees, 'mainnet').mintStartHeight).toBe(null);
  });
});
