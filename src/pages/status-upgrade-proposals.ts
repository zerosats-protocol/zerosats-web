// What the status page's upgrade proposals section shows (board item h11): the proposals still open first, then the
// most recent closed ones, each with its signalling window, votes and activation height in words.
import {
  EMERGENCY_SIGNAL_BLOCKS,
  EMERGENCY_THRESHOLD_BPS,
  NETWORK_UPGRADE_PARAMETERS,
  NORMAL_SIGNAL_BLOCKS,
  NORMAL_THRESHOLD_BPS,
  QUIET_PERIOD_BLOCKS,
  type ZsatNetwork,
} from 'zerosats-validator/consensus/params';
import type { UpgradeProposalStatus } from '../api/node-upgrade-proposals';
import type { AgreedUpgradeProposal } from '../api/upgrade-proposal-agreement';
import type { Locale } from '../i18n';
import { ESTIMATED_MINUTES_PER_BLOCK } from '../mint/mint-start';
import { formatApproximateWait } from '../mint/format-approximate-wait';
import type { Translator } from './page-types';

export const CLOSED_PROPOSALS_SHOWN = 3;

// The proposals not yet settled for good, in this order: still signalling, locked in, active.
const OPEN_ORDER: Partial<Record<UpgradeProposalStatus, number>> = {
  DEFINED: 0, SIGNALING: 0, LOCKED_IN: 1, ACTIVE: 2,
};
const SIGNALLING: readonly UpgradeProposalStatus[] = ['DEFINED', 'SIGNALING'];
const NEVER_APPLIES: readonly UpgradeProposalStatus[] = ['FAILED', 'CANCELLED_BY_LOCK', 'CANCELLED_BY_EMERGENCY'];

type Proposal = Pick<AgreedUpgradeProposal, 'id' | 'status' | 'channel' | 'firstSignalHeight' | 'closedHeight'
  | 'windowEndHeight'>;
const byId = (left: Proposal, right: Proposal) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

// Open proposals first (emergency before normal, then the newest first signal), then the CLOSED_PROPOSALS_SHOWN most
// recently closed ones. notShownCount: the closed ones left out here, and unlistedCount, those no node's list holds
// (beyond its cap). A proposal hidden because the nodes disagree on it is not "earlier" and not counted (B7): the
// disagreement note covers it.
export function orderUpgradeProposals<T extends Proposal>(proposals: readonly T[], unlistedCount: number): {
  shown: T[];
  notShownCount: number;
} {
  const open = proposals.filter((proposal) => OPEN_ORDER[proposal.status] !== undefined).sort((left, right) =>
    (OPEN_ORDER[left.status] as number) - (OPEN_ORDER[right.status] as number)
    || Number(right.channel === 'emergency') - Number(left.channel === 'emergency')
    || right.firstSignalHeight - left.firstSignalHeight
    || byId(left, right));
  const closed = proposals.filter((proposal) => OPEN_ORDER[proposal.status] === undefined).sort((left, right) =>
    (right.closedHeight ?? right.windowEndHeight) - (left.closedHeight ?? left.windowEndHeight)
    || right.firstSignalHeight - left.firstSignalHeight
    || byId(left, right)).slice(0, CLOSED_PROPOSALS_SHOWN);
  const shown = [...open, ...closed];
  return { shown, notShownCount: proposals.length - shown.length + Math.max(0, unlistedCount) };
}

export function shortHash(hash: string): string {
  return `${hash.slice(0, 8)}…${hash.slice(-8)}`;
}

export interface UpgradeProposalCells {
  title: string;
  status: string;
  explanation: string;
  proposer: { stakeId: string; apiUrl: string | null } | null;
  window: string;
  votes: string | null;
  activation: string;
  ruleHash: string;
  notImplemented: string | null;
}

export function upgradeProposalCells(proposal: AgreedUpgradeProposal, context: {
  // The chain tip the proposals were read at, and when.
  height: number;
  now: Date;
  locale: Locale;
  t: Translator;
  // API addresses of the staked nodes the chain lists, by stake (STAKE txid).
  apiUrlsByStake: ReadonlyMap<string, string>;
  // The last block in which the anchor node alone decides (ApiNetworkStatus.upgradeGuardianEndHeight).
  guardianEndHeight: number | null;
}): UpgradeProposalCells {
  const { height, locale, t } = context;
  const block = (value: number) => `#${value.toLocaleString(locale)}`;
  const key = (name: string) => `statusPage.upgrades.${name}`;
  const signalling = SIGNALLING.includes(proposal.status);
  const window = { first: block(proposal.firstSignalHeight), end: block(proposal.windowEndHeight) };
  const blocksLeft = Math.max(0, proposal.windowEndHeight - height);
  return {
    title: t(key('proposalTitle'), { version: proposal.V, lane: t(key(`lane.${proposal.channel}`)) }),
    status: t(key(`status.${proposal.status}`)),
    explanation: t(key(`statusExplanation.${proposal.status}`), { height: block(proposal.H) }),
    proposer: proposal.proposerStakeTxid === null ? null : {
      stakeId: proposal.proposerStakeTxid,
      apiUrl: context.apiUrlsByStake.get(proposal.proposerStakeTxid) ?? null,
    },
    window: signalling
      ? t(key('windowOpen'), { ...window, blocks: blocksLeft.toLocaleString(locale),
        wait: formatApproximateWait(blocksLeft, t) })
      : t(key('windowClosed'), { ...window, closed: block(proposal.closedHeight ?? proposal.windowEndHeight) }),
    votes: votesText(proposal, context),
    activation: activationText(proposal, context, block),
    ruleHash: shortHash(proposal.ruleHash),
    notImplemented: implementationText(proposal, t),
  };
}

// Whether the nodes compared run software that implements the proposal (counted per node, B2).
function implementationText(proposal: AgreedUpgradeProposal, t: Translator): string | null {
  const { implementedNodeCount: implemented, reportingNodeCount: nodes } = proposal;
  if (NEVER_APPLIES.includes(proposal.status) || implemented >= nodes) return null;
  return implemented === 0
    ? t('statusPage.upgrades.notImplemented')
    : t('statusPage.upgrades.partlyImplemented', { implemented, nodes });
}

// The support so far while a proposal signals, then the votes counted when its window closed. Inside the guardian
// period the anchor node decides alone, so no stake threshold is quoted (requiredVotes is still the lane share of the
// active stakes, recorded but not applied). A locked-in proposal shows its votes only: it had enough by definition.
function votesText(
  proposal: AgreedUpgradeProposal,
  context: { locale: Locale; t: Translator; guardianEndHeight: number | null },
): string | null {
  const { locale, t } = context;
  const key = (name: string) => `statusPage.upgrades.${name}`;
  const decidedHeight = proposal.closedHeight ?? proposal.windowEndHeight;
  const byAnchor = context.guardianEndHeight !== null && decidedHeight <= context.guardianEndHeight;
  if (SIGNALLING.includes(proposal.status)) {
    return t(key(byAnchor ? 'signalsGuardian' : 'signals'), { count: proposal.signalCount.toLocaleString(locale) });
  }
  if (proposal.requiredVotes === null) return null;
  const votes = proposal.voteCount.toLocaleString(locale);
  if (byAnchor) return t(key('votesGuardian'), { votes });
  if (proposal.status === 'LOCKED_IN' || proposal.status === 'ACTIVE') return t(key('votesLocked'), { votes });
  return t(key('votes'), { votes, required: proposal.requiredVotes.toLocaleString(locale) });
}

// H, with an approximate date while it lies ahead (ESTIMATED_MINUTES_PER_BLOCK per block, like every other wait).
function activationText(
  proposal: AgreedUpgradeProposal,
  context: { height: number; now: Date; locale: Locale; t: Translator },
  block: (value: number) => string,
): string {
  const { t } = context;
  const values = { height: block(proposal.H) };
  if (NEVER_APPLIES.includes(proposal.status)) return t('statusPage.upgrades.activationNever', values);
  // The rules apply from block H on, so they are in effect once the tip has reached H - 1.
  const blocksAhead = proposal.H - 1 - context.height;
  if (blocksAhead <= 0) return t('statusPage.upgrades.activationReached', values);
  // H can be as far as block 4,294,967,295; a date past what Date holds is shown as a dash (B1).
  const date = new Date(context.now.getTime() + blocksAhead * ESTIMATED_MINUTES_PER_BLOCK * 60_000);
  return t('statusPage.upgrades.activationAhead', {
    ...values,
    date: Number.isNaN(date.getTime()) ? '—'
      : date.toLocaleDateString(context.locale, { year: 'numeric', month: 'short', day: 'numeric' }),
    wait: formatApproximateWait(blocksAhead, t),
  });
}

// What signalling, lock-in and activation mean, with this network's numbers. The guardian rule only where it applies.
export function upgradeHelpParagraphs(network: ZsatNetwork, locale: Locale, t: Translator): string[] {
  const parameters = NETWORK_UPGRADE_PARAMETERS[network];
  const percent = (bps: number) => (bps / 100).toLocaleString(locale);
  return [
    t('statusPage.upgrades.helpSignal', { normal: NORMAL_SIGNAL_BLOCKS.toLocaleString(locale),
      emergency: EMERGENCY_SIGNAL_BLOCKS.toLocaleString(locale) }),
    t('statusPage.upgrades.helpLock', { normalPercent: percent(NORMAL_THRESHOLD_BPS),
      emergencyPercent: percent(EMERGENCY_THRESHOLD_BPS),
      minNodes: parameters.minValidNodesToLockIn.toLocaleString(locale) }),
    ...(parameters.guardianEnabled ? [t('statusPage.upgrades.helpGuardian')] : []),
    t('statusPage.upgrades.helpActivate', { quiet: QUIET_PERIOD_BLOCKS }),
  ];
}
