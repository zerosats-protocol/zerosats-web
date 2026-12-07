// A node's /status.upgrade (validator 4f68efee0, spec-upgrade-safety R3/R4): its software's rule version and where
// the network stands on a rule upgrade. A node built before rule version 2 (4caffddd8) has no such field.
import { minLotPriceSatsForRuleVersion } from 'zerosats-validator/consensus/params';
import { isSafeIntegerAtLeast, requireHash, requireRecord, throwInvalid } from './node-validation-helpers';
import type { RawUpgradeProposalList } from './node-upgrade-proposals';

export type NodeUpgradeStatus = 'CURRENT' | 'UPGRADE_REQUIRED' | 'OUTDATED';
const UPGRADE_STATUSES: readonly NodeUpgradeStatus[] = ['CURRENT', 'UPGRADE_REQUIRED', 'OUTDATED'];

export interface NodeUpgradeView {
  // The highest rule version the node's software implements.
  runningVersion: number;
  // UPGRADE_REQUIRED: an upgrade the node does not implement has locked in. OUTDATED: that upgrade is active.
  status: NodeUpgradeStatus;
  requiredUpgrade: { V: number; H: number; ruleHash: string } | null;
  // The highest locked upgrade on chain: rule version V applies from block H.
  lockedUpgrade: { V: number; H: number } | null;
  // The next block is in [H - 12, H): no LIST, BUY or TRANSFER may be built.
  quietPeriod: boolean;
  // The upgrade proposals on chain, unread: the status page checks them (node-upgrade-proposals.ts). Absent for
  // software from before the list was capped (f6730d84b): it sends no total and no proposers, and is not compared.
  proposalList?: RawUpgradeProposalList;
}

export function validateUpgrade(value: unknown): NodeUpgradeView | undefined {
  if (value === undefined) return undefined;
  const upgrade = requireRecord(value, 'status.upgrade');
  if (!isSafeIntegerAtLeast(upgrade.runningVersion, 1)) {
    throwInvalid('status.upgrade.runningVersion', 'must be a positive safe integer');
  }
  if (!UPGRADE_STATUSES.includes(upgrade.status as NodeUpgradeStatus)) {
    throwInvalid('status.upgrade.status', 'must be CURRENT, UPGRADE_REQUIRED or OUTDATED');
  }
  if (typeof upgrade.quietPeriod !== 'boolean') throwInvalid('status.upgrade.quietPeriod', 'must be boolean');
  const lockedUpgrade = upgrade.lockedUpgrade === null ? null : versionAt(upgrade.lockedUpgrade, 'lockedUpgrade');
  let requiredUpgrade: NodeUpgradeView['requiredUpgrade'] = null;
  if (upgrade.requiredUpgrade !== null) {
    const required = requireRecord(upgrade.requiredUpgrade, 'status.upgrade.requiredUpgrade');
    requireHash(required.ruleHash, 'status.upgrade.requiredUpgrade.ruleHash');
    requiredUpgrade = { ...versionAt(required, 'requiredUpgrade'), ruleHash: String(required.ruleHash) };
  }
  return {
    runningVersion: upgrade.runningVersion as number,
    status: upgrade.status as NodeUpgradeStatus,
    requiredUpgrade,
    lockedUpgrade,
    quietPeriod: upgrade.quietPeriod,
    ...(upgrade.proposalCount === undefined
      ? {}
      : { proposalList: { proposalCount: upgrade.proposalCount, proposals: upgrade.proposals } }),
  };
}

function versionAt(value: unknown, field: string): { V: number; H: number } {
  const record = requireRecord(value, `status.upgrade.${field}`);
  if (!isSafeIntegerAtLeast(record.V, 1) || !isSafeIntegerAtLeast(record.H)) {
    throwInvalid(`status.upgrade.${field}`, 'must have a positive V and a nonnegative H');
  }
  return { V: record.V as number, H: record.H as number };
}

// A rule version this page can build for: the validator it was built with has a market table row for it.
export function isSupportedRuleVersion(ruleVersion: unknown): ruleVersion is number {
  if (typeof ruleVersion !== 'number' || !Number.isSafeInteger(ruleVersion) || ruleVersion < 1) return false;
  try {
    minLotPriceSatsForRuleVersion(ruleVersion);
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

export interface UpgradeAwareNode { url: string; ruleVersion: number; upgrade: NodeUpgradeView | null }

type ExclusionCode = 'RULE_VERSION_UNSUPPORTED' | 'NODE_OUTDATED';

// The network's rule version as the upgrade-aware nodes report it: the version at least two thirds of them report
// (the two-thirds rule of findAgreedRoot). Without such a version, the lowest one reported, so that a disagreement
// leaves fewer nodes out rather than more; the two-thirds check on the rule version then holds every build
// (agreedRuleState). 1 when no node is upgrade-aware.
export function referenceRuleVersion(versions: readonly number[]): number {
  if (versions.length === 0) return 1;
  const agreed = [...new Set(versions)]
    .find((version) => versions.filter((other) => other === version).length * 3 >= versions.length * 2);
  return agreed ?? Math.min(...versions);
}

// Which nodes may take part in the agreement check and in trading. A node is left out when:
// - it reports a rule version this page cannot build for (the page is older than the network, AGENTS.md §10);
// - it says it is OUTDATED (it also answers 503 NODE_OUTDATED to rule-dependent requests);
// - its runningVersion is below the rule version the upgrade-aware nodes report;
// - it has no /status.upgrade at all (built before rule version 2: it never refuses anything and serves no rule state
//   for the builders) while another node is CURRENT, or once rule version 2 is active.
// A node that is UPGRADE_REQUIRED stays in: its root must still match, and trading waits on it (agreedRuleState), so
// one node claiming CURRENT can never become the only node trusted (Fable review round 3, R2). This is the validator
// wallet API's comparison (c01253541, fetchAgreedSnapshots), which this page's own node pool follows. The reference
// version is referenceRuleVersion's: never one node's word, so a node that overstates its version cannot get the
// honest nodes left out (Fable review round 5, W1).
export function excludeOutdatedNodes<T extends UpgradeAwareNode>(nodes: readonly T[]): {
  kept: T[];
  excluded: Array<{ node: T; code: ExclusionCode }>;
} {
  const excluded: Array<{ node: T; code: ExclusionCode }> = [];
  const supported = nodes.filter((node) => {
    if (isSupportedRuleVersion(node.ruleVersion)) return true;
    excluded.push({ node, code: 'RULE_VERSION_UNSUPPORTED' });
    return false;
  });
  const reference = referenceRuleVersion(supported.flatMap((node) => node.upgrade === null ? [] : [node.ruleVersion]));
  const someCurrent = supported.some((node) => node.upgrade?.status === 'CURRENT');
  const kept = supported.filter((node) => {
    const outdated = node.upgrade === null ? someCurrent || reference >= 2
      : node.upgrade.status === 'OUTDATED' || node.upgrade.runningVersion < reference;
    if (outdated) excluded.push({ node, code: 'NODE_OUTDATED' });
    return !outdated;
  });
  return { kept, excluded };
}

// A node its own answer does not leave out: it reports its rule state (built for rule version 2 or later), is not
// OUTDATED, runs the rule version it reports, and that version is one this page builds for. Only such a node starts a
// display check's grace period (node-pool.ts): a node excludeOutdatedNodes might leave out once the other answers are
// in must not cut the wait for them short (Fable review 2026-11-25, C2 and C3).
export function keptOnItsOwnAnswer(node: UpgradeAwareNode): boolean {
  return node.upgrade !== null && excludeOutdatedNodes([node]).kept.length === 1;
}
