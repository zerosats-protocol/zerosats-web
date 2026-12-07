// A node's /status.upgrade.proposals and proposalCount (validator dcdbd1b1b): the rule upgrade proposals on chain, so
// that people can read and discuss a proposal while it still signals, not only once it has locked in (board item h11).
// Checked as strictly as the rest of /status, but only where the list is shown: this module loads with the status
// page, not with every page, and a malformed list leaves that node's list out instead of the node itself.
import {
  EMERGENCY_SIGNAL_BLOCKS,
  NORMAL_SIGNAL_BLOCKS,
  upgradeGuardianEndHeight,
  type ZsatNetwork,
} from 'zerosats-validator/consensus/params';
import { isSafeIntegerAtLeast, requireHash, requireRecord, throwInvalid } from './node-validation-helpers';

// The node's own cap on the list (node-api/views.mjs MAX_STATUS_UPGRADE_PROPOSALS); proposalCount is the total.
export const MAX_STATUS_UPGRADE_PROPOSALS = 32;
// An upgrade signal carries V in two bytes and H in four (the DIGEST encoding).
const MAX_SIGNAL_VERSION = 0xffff;
const MAX_SIGNAL_HEIGHT = 0xffff_ffff;

export type UpgradeLane = 'normal' | 'emergency';
const LANES: readonly UpgradeLane[] = ['normal', 'emergency'];

// The proposal lifecycle of packages/zsat-core/src/state/upgrade-voting.mjs: DEFINED in the block of its first
// signal, SIGNALING until its window ends, then LOCKED_IN (ACTIVE from H on) or FAILED. A proposal still signalling
// when another one locks in is CANCELLED_BY_LOCK, or CANCELLED_BY_EMERGENCY for a normal one an emergency one beat.
export type UpgradeProposalStatus = 'DEFINED' | 'SIGNALING' | 'LOCKED_IN' | 'ACTIVE' | 'FAILED' | 'CANCELLED_BY_LOCK'
  | 'CANCELLED_BY_EMERGENCY';
const STATUSES: readonly UpgradeProposalStatus[] = ['DEFINED', 'SIGNALING', 'LOCKED_IN', 'ACTIVE', 'FAILED',
  'CANCELLED_BY_LOCK', 'CANCELLED_BY_EMERGENCY'];

export interface UpgradeProposal {
  // channel:V:H:ruleHash:firstSignalHeight, as the consensus rules build it.
  id: string;
  channel: UpgradeLane;
  // The rule version proposed, and the block H from which it would apply.
  V: number;
  H: number;
  ruleHash: string;
  // The stake (its STAKE txid) whose DIGEST opened the proposal.
  proposerStakeTxid: string | null;
  status: UpgradeProposalStatus;
  // Whether the node's software implements the proposed rules.
  implemented: boolean;
  firstSignalHeight: number;
  // The last block of the signalling window.
  windowEndHeight: number;
  closedHeight: number | null;
  // Stakes whose latest signal backs it while it signals.
  signalCount: number;
  // The votes counted when the window closed, and how many it needed; requiredVotes is null until then.
  voteCount: number;
  requiredVotes: number | null;
}

export interface UpgradeProposalList {
  proposalCount: number;
  proposals: UpgradeProposal[];
}

export function signalWindowBlocks(lane: UpgradeLane): number {
  return lane === 'normal' ? NORMAL_SIGNAL_BLOCKS : EMERGENCY_SIGNAL_BLOCKS;
}

// The last block of the upgrade guardian period, in which the anchor node alone decides whether a proposal locks in
// (validator upgradeGuardianEndHeight); null on a network without one or while the mint start is unknown. The mint
// closes before its timeout only by selling out, so an earlier close is the sold-out height, as the replay reads it
// (zsat-core mintSoldOutHeightFromClose). Until the mint closes the end is the hard cap, which a sell-out can move up.
export function upgradeGuardianEnd(network: ZsatNetwork, mint: {
  startHeight: number | null;
  closeHeight: number | null;
  durationBlocks: number;
}): number | null {
  if (mint.startHeight === null) return null;
  const soldOutHeight = mint.closeHeight !== null && mint.closeHeight >= mint.startHeight
    && mint.closeHeight < mint.startHeight + mint.durationBlocks ? mint.closeHeight : null;
  return upgradeGuardianEndHeight(network, { mintStartHeight: mint.startHeight, mintSoldOutHeight: soldOutHeight });
}

// The list as /status sent it (validateUpgrade keeps it unread).
export interface RawUpgradeProposalList {
  proposalCount: unknown;
  proposals: unknown;
}

export function validateUpgradeProposals(upgrade: RawUpgradeProposalList): UpgradeProposalList {
  if (!Array.isArray(upgrade.proposals) || upgrade.proposals.length > MAX_STATUS_UPGRADE_PROPOSALS) {
    throwInvalid('status.upgrade.proposals', `must be a list of at most ${MAX_STATUS_UPGRADE_PROPOSALS}`);
  }
  const proposals = upgrade.proposals
    .map((value, index) => validateProposal(value, `status.upgrade.proposals.${index}`));
  if (new Set(proposals.map((proposal) => proposal.id)).size !== proposals.length) {
    throwInvalid('status.upgrade.proposals', 'must not repeat a proposal');
  }
  if (!isSafeIntegerAtLeast(upgrade.proposalCount, proposals.length)) {
    throwInvalid('status.upgrade.proposalCount', 'must be a safe integer at least the number of proposals listed');
  }
  return { proposalCount: upgrade.proposalCount, proposals };
}

function validateProposal(value: unknown, label: string): UpgradeProposal {
  const record = requireRecord(value, label);
  const channel = record.channel as UpgradeLane;
  if (!LANES.includes(channel)) throwInvalid(`${label}.channel`, 'must be normal or emergency');
  if (!STATUSES.includes(record.status as UpgradeProposalStatus)) throwInvalid(`${label}.status`, 'is not known');
  if (typeof record.implemented !== 'boolean') throwInvalid(`${label}.implemented`, 'must be boolean');
  // The ranges consensus accepts in an upgrade signal (B1, Fable review 2026-11-25): a proposal for V = 0 is a valid
  // chain record, and refusing it made the whole list malformed, so one such DIGEST emptied the section for everyone.
  const V = requireInteger(record.V, `${label}.V`, 0, MAX_SIGNAL_VERSION);
  const H = requireInteger(record.H, `${label}.H`, 0, MAX_SIGNAL_HEIGHT);
  const ruleHash = requireHash(record.ruleHash, `${label}.ruleHash`);
  const proposerStakeTxid = record.proposerStakeTxid === null
    ? null
    : requireHash(record.proposerStakeTxid, `${label}.proposerStakeTxid`);
  const firstSignalHeight = requireInteger(record.firstSignalHeight, `${label}.firstSignalHeight`);
  const windowEndHeight = requireInteger(record.windowEndHeight, `${label}.windowEndHeight`);
  if (windowEndHeight !== firstSignalHeight + signalWindowBlocks(channel) - 1) {
    throwInvalid(`${label}.windowEndHeight`, 'must end the signalling window of its lane');
  }
  if (record.id !== `${channel}:${V}:${H}:${ruleHash}:${firstSignalHeight}`) {
    throwInvalid(`${label}.id`, 'must be channel:V:H:ruleHash:firstSignalHeight');
  }
  return {
    id: record.id,
    channel,
    V,
    H,
    ruleHash,
    proposerStakeTxid,
    status: record.status as UpgradeProposalStatus,
    implemented: record.implemented,
    firstSignalHeight,
    windowEndHeight,
    closedHeight: record.closedHeight === null ? null : requireInteger(record.closedHeight, `${label}.closedHeight`),
    signalCount: requireInteger(record.signalCount, `${label}.signalCount`),
    voteCount: requireInteger(record.voteCount, `${label}.voteCount`),
    requiredVotes: record.requiredVotes === null
      ? null
      : requireInteger(record.requiredVotes, `${label}.requiredVotes`),
  };
}

function requireInteger(value: unknown, label: string, minimum = 0, maximum = Number.MAX_SAFE_INTEGER): number {
  if (!isSafeIntegerAtLeast(value, minimum) || value > maximum) {
    throwInvalid(label, `must be a safe integer from ${minimum} to ${maximum}`);
  }
  return value;
}
