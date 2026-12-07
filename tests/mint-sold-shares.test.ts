import { describe, expect, it } from 'vitest';
import { getMintSoldShares } from '../src/mint/sold-shares';
import type { RegtestStatus } from '../src/wallet/regtest-client';
import type { NodeSnapshot } from '../src/node/snapshot-types';

const snapshot: NodeSnapshot = {
  mintedShares: 45,
  totalShares: 100,
  nodeCount: 12,
  observerNodeCount: 12,
  stakedNodeCount: 0,
  mintStartHeight: 840_000,
  marketOpenHeight: 840_000,
  marketCandidateSinceHeight: null,
  mintCloseHeight: 840_000,
  marketOpened: false,
  height: 840_120,
  referral: {
    eligible: false,
    referralCode: '',
    boundAddresses: 0,
    earnedSats: '0',
    mintedRewardAtomic: '0',
    referredVolumeSats: '0',
    entries: [],
  },
  node: {
    online: false,
    statusRoot: '',
    matchingNodes: 0,
    stakedAtomic: '0',
    earnedSats: '0',
    trades: 0,
    networkNodes: 0,
    signatureRecords: [],
  },
};

const connectedRegtest: RegtestStatus = {
  connected: true,
  address: null,
  secondAddress: null,
  height: 840_120,
  mintStartHeight: 840_000,
  mintEndHeight: 852_096,
  mintEnded: false,
  pending: 0,
  available: 0,
  mint: { txid: 'test', height: 840_120, shares: 12, maxShares: 1_890 },
};

describe('mint sold share source', () => {
  it('uses the connected regtest sold share count', () => {
    expect(getMintSoldShares(snapshot, connectedRegtest)).toBe(12);
  });

  it('uses the snapshot count when regtest is disconnected', () => {
    expect(getMintSoldShares(snapshot, { ...connectedRegtest, connected: false })).toBe(45);
  });

  it('uses the snapshot count before the regtest wallet has minted', () => {
    expect(getMintSoldShares(snapshot, { ...connectedRegtest, mint: null })).toBe(45);
  });
});
