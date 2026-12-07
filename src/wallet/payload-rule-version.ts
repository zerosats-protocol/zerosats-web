// Every payload header carries the rule version of the block it confirms in; replay accepts no other version. The
// validator's builders (cbb749bb4) take it from statusView.ruleVersion and refuse LIST, BUY and TRANSFER on
// statusView.upgrade; agreedRawStatusView makes two thirds of the compared nodes agree on both. This module checks the
// same against every agreeing node's /status before anything is built: the version must be one this page
// implements, and a trade waits while any of them is in the quiet period or not CURRENT. A payload built with the old
// version after an upgrade is invalid: a BUY then pays the seller and the buyer gets nothing.
import type { CheckedNode } from '../api/node-pool';
import { isSupportedRuleVersion, type NodeUpgradeStatus, type NodeUpgradeView } from '../api/node-upgrade';

// The payloads this site builds, by the transaction a user starts. A merge or a voucher transfer is a TRANSFER.
export type PayloadOperation = 'MINT' | 'CLAIM' | 'TRANSFER' | 'LIST' | 'BUY' | 'CANCEL' | 'STAKE' | 'UNSTAKE'
  | 'VOUCHER_BUY';
// spec-upgrade-safety R4: no LIST, BUY or TRANSFER is built in the quiet period [H - 12, H), so none is built under
// one rule version and confirmed under the next. The other payloads are not held back.
const TRADING_OPERATIONS: ReadonlySet<PayloadOperation> = new Set(['LIST', 'BUY', 'TRANSFER']);
// What one node alone may not decide (Fable review round 5, W2a): the trades, and the payloads that pay BTC (MINT,
// VOUCHER_BUY) or lock a stake (STAKE, which commits at least the minimum stake and is never urgent). CANCEL,
// UNSTAKE and CLAIM only take back or collect what the wallet already owns, so they stay open; a CLAIM that binds a
// referrer payoutSeq is held by its own check (referrer-payout-seq.ts).
const AGREEMENT_GATED_OPERATIONS: ReadonlySet<PayloadOperation> = new Set([...TRADING_OPERATIONS, 'MINT',
  'VOUCHER_BUY', 'STAKE']);

export interface AgreedRuleState {
  // The rule version of the next block that at least two thirds of the agreeing nodes report.
  ruleVersion: number;
  // The highest locked upgrade that at least two thirds of the upgrade-aware agreeing nodes report, or null.
  lockedUpgrade: NodeUpgradeView['lockedUpgrade'];
  // True as soon as one upgrade-aware agreeing node is in the quiet period: building one block too early is harmless,
  // one block too late loses a buyer's BTC.
  quietPeriod: boolean;
  // CURRENT unless an upgrade-aware agreeing node is not (it lacks a locked upgrade, or is outdated).
  status: NodeUpgradeStatus;
}

type RuleNode = Pick<CheckedNode, 'ruleVersion' | 'upgrade'>;

// The same shape as node-transaction-shared's codedError, which this module cannot import (that one loads the
// backend, and the backend loads this module).
function codedError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

// The value at least two thirds of `values` share (the same rule as findAgreedRoot), or undefined.
function twoThirds<T>(values: readonly T[], key: (value: T) => string): T | undefined {
  const counts = new Map<string, { value: T; count: number }>();
  for (const value of values) {
    const entry = counts.get(key(value)) ?? { value, count: 0 };
    entry.count += 1;
    counts.set(key(value), entry);
  }
  return [...counts.values()].find((entry) => entry.count * 3 >= values.length * 2)?.value;
}

export function agreedRuleState(nodes: readonly RuleNode[]): AgreedRuleState {
  if (nodes.length === 0) throw codedError('RULE_VERSION_UNAVAILABLE', 'no agreeing node reported a rule version');
  const ruleVersion = twoThirds(nodes.map((node) => node.ruleVersion), String);
  if (ruleVersion === undefined) {
    // Nodes either side of an activation height report different versions; wait until they agree.
    throw codedError('RULE_VERSION_DISAGREEMENT', 'the agreeing nodes report different rule versions');
  }
  const upgrades = nodes.flatMap((node) => node.upgrade === null ? [] : [node.upgrade]);
  const lockedUpgrade = upgrades.length === 0 ? null
    : twoThirds(upgrades.map((upgrade) => upgrade.lockedUpgrade), (locked) => JSON.stringify(locked)) ?? null;
  return {
    ruleVersion,
    lockedUpgrade,
    quietPeriod: upgrades.some((upgrade) => upgrade.quietPeriod),
    status: upgrades.find((upgrade) => upgrade.status !== 'CURRENT')?.status ?? 'CURRENT',
  };
}

// The agreement a trade relies on, in the shape of the validator's verifyNodeEndpointAgreement result (a4fdc41c5):
// not tradeable when several nodes answered but only one could be compared (Fable review round 3, R2): whatever left
// the others out, one node alone does not decide a trade. The validator's LIST, BUY and TRANSFER builders refuse such
// an agreement too (NODE_AGREEMENT_NOT_TRADEABLE) when it is attached as statusView.agreement (node-tx-backend.ts).
export interface NodeAgreement {
  readonly askedNodes: number;
  readonly comparedNodes: number;
  readonly tradeable: boolean;
}

export function nodeAgreement(askedNodes: number, comparedNodes: number): NodeAgreement {
  return { askedNodes, comparedNodes, tradeable: comparedNodes >= Math.min(askedNodes, 2) };
}

export function assertPayloadAllowed(
  state: AgreedRuleState,
  operation: PayloadOperation,
  agreement: NodeAgreement = nodeAgreement(1, 1),
): void {
  if (AGREEMENT_GATED_OPERATIONS.has(operation) && !agreement.tradeable) {
    throw codedError('SINGLE_NODE_COMPARED', 'only one of the nodes that answered could be compared');
  }
  if (!TRADING_OPERATIONS.has(operation)) return;
  if (state.quietPeriod) {
    throw codedError('UPGRADE_QUIET_PERIOD', 'LIST, BUY and TRANSFER wait until the rule upgrade is active');
  }
  if (state.status !== 'CURRENT') {
    throw codedError('NODE_UPGRADE_REQUIRED', 'an agreeing node is not current with the locked rule upgrade');
  }
}

// The agreed rule state for the payload about to be built; throws instead when it may not be built now.
export function checkPayloadRules(
  nodes: readonly RuleNode[],
  operation: PayloadOperation,
  answeredCount = nodes.length,
): AgreedRuleState {
  const state = agreedRuleState(nodes);
  if (!isSupportedRuleVersion(state.ruleVersion)) {
    // The nodes agree on a version this page's validator does not implement: the page is older than the network.
    throw codedError('RULE_VERSION_UNSUPPORTED', `rule version ${state.ruleVersion} is newer than this page`);
  }
  assertPayloadAllowed(state, operation, nodeAgreement(answeredCount, nodes.length));
  return state;
}
