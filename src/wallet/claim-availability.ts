import type { NetworkStage, NodeSnapshot } from '../node/snapshot-types';
import { getMintProgress } from '../node/mint-progress';
import type { ApiClaimRecord } from '../api/types';
import type { RegtestStatus } from './regtest-client';

export interface ClaimDataSource {
  records: ApiClaimRecord[];
  pendingAmount: bigint;
}

type RegtestConnection = Pick<RegtestStatus, 'connected'> | null;

export function selectDataSource<T>(
  regtest: RegtestConnection,
  regtestData: T,
  apiData: T,
): { source: 'regtest' | 'api'; data: T } {
  const source = regtest?.connected === true ? 'regtest' : 'api';
  return {
    source,
    data: source === 'regtest' ? regtestData : apiData,
  };
}

export function selectClaimData(
  regtest: RegtestStatus | null,
  records: ApiClaimRecord[],
  pendingAmount: bigint,
): ClaimDataSource {
  const regtestPendingAmount = BigInt(regtest?.pending ?? 0);
  const regtestData = regtest?.mint && regtestPendingAmount > 0n
    ? {
      records: [{ id: regtest.mint.txid, amountZsat: regtestPendingAmount }],
      pendingAmount: regtestPendingAmount,
    }
    : { records: [], pendingAmount: 0n };

  return selectDataSource(regtest, regtestData, { records, pendingAmount }).data;
}

interface RegtestMintState {
  connected: boolean;
  mintEnded: boolean;
}

interface RegtestBlockWindow {
  connected: boolean;
  height: number;
  mintEndHeight: number | null;
}

export function isClaimAvailable(
  stage: NetworkStage,
  regtest: RegtestMintState | null,
): boolean {
  if (regtest?.connected) return regtest.mintEnded;
  return stage !== 'mint';
}

export function getClaimBlocksRemaining(
  snapshot: NodeSnapshot,
  regtest: RegtestBlockWindow | null,
): number | null {
  if (regtest?.connected && regtest.mintEndHeight !== null) {
    return Math.max(0, regtest.mintEndHeight - regtest.height);
  }
  return getMintProgress(snapshot).remainingBlocks;
}
