import type { NodeSnapshot } from '../node/snapshot-types';
import type { RegtestStatus } from '../wallet/regtest-client';

export function getMintSoldShares(snapshot: NodeSnapshot, regtest: RegtestStatus | null): number {
  if (regtest?.connected && regtest.mint) {
    return regtest.mint.shares;
  }

  return snapshot.mintedShares;
}
