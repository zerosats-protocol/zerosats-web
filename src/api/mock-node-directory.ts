import { GENESIS_RULE_VERSION, STATUS_DIGEST_INTERVAL_BLOCKS } from 'zerosats-validator/consensus/params';
import type { NodeSnapshot } from '../node/snapshot-types';
import type { NodeDirectory, NodeDirectoryRow } from './node-directory';

// The example node list matches the example snapshot's node counts. The last staked node is offline, and while the
// example divergence is on the first staked node reports a different state root.
export function makeMockNodeDirectory(snapshot: NodeSnapshot, divergenceActive: boolean): NodeDirectory {
  const stakedNodeCount = snapshot.stakedNodeCount ?? 0;
  const observerNodeCount = snapshot.observerNodeCount ?? 0;
  const lastDigestHeight = Math.floor(snapshot.height / STATUS_DIGEST_INTERVAL_BLOCKS) * STATUS_DIGEST_INTERVAL_BLOCKS;
  const staked = Array.from({ length: stakedNodeCount }, (_value, index): NodeDirectoryRow => {
    const offline = index === stakedNodeCount - 1;
    const apiUrl = `https://staked-${index + 1}.zerosats.example`;
    return {
      apiUrl,
      probeUrl: apiUrl,
      role: 'staked',
      stakeId: mockStakeId(index),
      lastDigestHeight,
      reachability: offline ? 'offline' : 'online',
      height: offline ? null : snapshot.height,
      runningVersion: offline ? null : GENESIS_RULE_VERSION,
      rootAgreement: offline ? 'unknown' : divergenceActive && index === 0 ? 'differs' : 'agrees',
    };
  });
  const observers = Array.from({ length: observerNodeCount }, (_value, index): NodeDirectoryRow => {
    const apiUrl = `https://observer-${index + 1}.zerosats.example`;
    return {
      apiUrl,
      probeUrl: apiUrl,
      role: 'observer',
      stakeId: null,
      lastDigestHeight: null,
      reachability: 'online',
      height: snapshot.height,
      runningVersion: GENESIS_RULE_VERSION,
      rootAgreement: 'agrees',
    };
  });
  return {
    rows: [...staked, ...observers],
    stakedNodeCount,
    observerNodeCount,
    stakedListAvailable: true,
    comparedAtHeight: snapshot.height,
  };
}

// GET /nodes uses the stake's 64-hex-digit transaction ID as its stake ID.
function mockStakeId(index: number): string {
  return (index + 1).toString(16).padStart(2, '0').repeat(32);
}
