import { useEffect, useState } from 'preact/hooks';
import { minimumStakeAtomicForRuleVersion, type ZsatNetwork } from 'zerosats-validator/consensus/params';
import type { ZsatApi } from '../api/types';

// The minimum STAKE is a consensus value per rule version (validator 4caffddd8). Without a version, or with one this
// validator does not know, the minimum is unknown and nothing may be staked (never the genesis value as a guess;
// AGENTS.md §10).
export function minimumStakeForRuleVersion(network: ZsatNetwork, ruleVersion: unknown): bigint | null {
  if (typeof ruleVersion !== 'number' || !Number.isSafeInteger(ruleVersion) || ruleVersion < 0) return null;
  try {
    return minimumStakeAtomicForRuleVersion(network, ruleVersion);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

// The node's /status.stats.minimumStakeAtomic, computed for the rule version of the next block; null without one.
export function reportedMinimumStake(minimumStakeAtomic: unknown): bigint | null {
  return typeof minimumStakeAtomic === 'string' && /^[1-9][0-9]*$/.test(minimumStakeAtomic)
    ? BigInt(minimumStakeAtomic) : null;
}

// The minimum stake in atomic units for the stake page: undefined while the network status is being read, null when
// it is unknown. Sending the STAKE checks it again against the agreeing nodes' rule version (node-stake.ts).
export function useMinimumStake(api: ZsatApi, dataVersion: number): bigint | null | undefined {
  const [minimum, setMinimum] = useState<bigint | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    api.getNetworkStatus()
      .then((status) => { if (active) setMinimum(reportedMinimumStake(status.minimumStakeAtomic)); })
      .catch(() => { if (active) setMinimum(null); });
    return () => { active = false; };
  }, [api, dataVersion]);
  return minimum;
}
