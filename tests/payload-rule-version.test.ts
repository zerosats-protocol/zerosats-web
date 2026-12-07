import { describe, expect, it } from 'vitest';
import type { NodeUpgradeView } from '../src/api/node-upgrade';
import {
  agreedRuleState,
  assertPayloadAllowed,
  checkPayloadRules,
  type PayloadOperation,
} from '../src/wallet/payload-rule-version';
import { UNSUPPORTED_RULE_VERSION } from './helpers/unsupported-rule-version';

// A rule version 2 node at block H - 1 of an upgrade locked at H = 336,000: the next block runs rule version 2.
const ACTIVE: NodeUpgradeView = {
  runningVersion: 2, status: 'CURRENT', requiredUpgrade: null, lockedUpgrade: { V: 2, H: 336_000 }, quietPeriod: false,
};
// The same node twelve blocks earlier: the next block is in the quiet period [H - 12, H) and still runs version 1.
const QUIET: NodeUpgradeView = { ...ACTIVE, quietPeriod: true };
const node = (ruleVersion: number, upgrade: NodeUpgradeView | null) => ({ ruleVersion, upgrade });
const ALL: PayloadOperation[] = ['MINT', 'CLAIM', 'TRANSFER', 'LIST', 'BUY', 'CANCEL', 'STAKE', 'UNSTAKE',
  'VOUCHER_BUY'];

describe('the payload rule version comes from the nodes that agree, not from one node', () => {
  it('is rule version 2 once two thirds of the agreeing nodes report it for the next block', () => {
    expect(checkPayloadRules([node(2, ACTIVE), node(2, ACTIVE), node(1, null)], 'BUY')).toEqual({
      ruleVersion: 2, lockedUpgrade: { V: 2, H: 336_000 }, quietPeriod: false, status: 'CURRENT',
    });
  });

  it('is checked for STAKE and UNSTAKE as for every other payload', () => {
    for (const operation of ALL) {
      expect(checkPayloadRules([node(2, ACTIVE), node(2, ACTIVE)], operation).ruleVersion, operation).toBe(2);
    }
  });

  it('does not follow one node that reports another version: one of two decides nothing', () => {
    expect(() => checkPayloadRules([node(2, ACTIVE), node(1, ACTIVE)], 'STAKE'))
      .toThrow(expect.objectContaining({ code: 'RULE_VERSION_DISAGREEMENT' }));
    expect(agreedRuleState([node(1, ACTIVE), node(1, ACTIVE), node(2, ACTIVE)]).ruleVersion).toBe(1);
  });

  it('keeps rule version 1 on a network of nodes built before rule version 2', () => {
    expect(agreedRuleState([node(1, null), node(1, null)])).toEqual({
      ruleVersion: 1, lockedUpgrade: null, quietPeriod: false, status: 'CURRENT',
    });
  });

  it('says the page is older than the network for a version its validator does not implement', () => {
    const unknown = node(UNSUPPORTED_RULE_VERSION, null);
    expect(() => checkPayloadRules([unknown, unknown], 'CANCEL'))
      .toThrow(expect.objectContaining({ code: 'RULE_VERSION_UNSUPPORTED' }));
  });
});

describe('LIST, BUY and TRANSFER wait out a rule upgrade', () => {
  it('refuses them in the quiet period, as soon as one agreeing node is in it, and nothing else', () => {
    const state = agreedRuleState([node(1, QUIET), node(1, { ...QUIET, quietPeriod: false })]);
    expect(state.quietPeriod).toBe(true);
    for (const operation of ['LIST', 'BUY', 'TRANSFER'] as const) {
      expect(() => assertPayloadAllowed(state, operation), operation)
        .toThrow(expect.objectContaining({ code: 'UPGRADE_QUIET_PERIOD' }));
    }
    // CANCEL among them: a lot expired by the upgrade can always be taken back.
    for (const operation of ALL.filter((name) => !['LIST', 'BUY', 'TRANSFER'].includes(name))) {
      expect(() => assertPayloadAllowed(state, operation), operation).not.toThrow();
    }
  });

  it('builds no BUY in the quiet period', () => {
    expect(() => checkPayloadRules([node(1, QUIET), node(1, QUIET)], 'BUY'))
      .toThrow(expect.objectContaining({ code: 'UPGRADE_QUIET_PERIOD' }));
  });

  it('refuses them while an agreeing node is not current with the locked upgrade', () => {
    const behind: NodeUpgradeView = { ...ACTIVE, status: 'UPGRADE_REQUIRED', lockedUpgrade: { V: 3, H: 340_000 },
      requiredUpgrade: { V: 3, H: 340_000, ruleHash: 'ab'.repeat(32) } };
    const state = agreedRuleState([node(2, ACTIVE), node(2, behind), node(2, ACTIVE)]);
    expect(state.status).toBe('UPGRADE_REQUIRED');
    expect(() => assertPayloadAllowed(state, 'TRANSFER'))
      .toThrow(expect.objectContaining({ code: 'NODE_UPGRADE_REQUIRED' }));
    expect(() => assertPayloadAllowed(state, 'CANCEL')).not.toThrow();
  });

  it('refuses them when several nodes answered but only one could be compared (R2)', () => {
    const one = [node(2, ACTIVE)];
    for (const operation of ['LIST', 'BUY', 'TRANSFER'] as const) {
      expect(() => checkPayloadRules(one, operation, 3), operation)
        .toThrow(expect.objectContaining({ code: 'SINGLE_NODE_COMPARED' }));
    }
    expect(() => checkPayloadRules(one, 'CANCEL', 3)).not.toThrow();
    // W2a: nor one node alone for a payload that pays BTC or locks a stake; taking back and collecting stay open.
    for (const operation of ['MINT', 'VOUCHER_BUY', 'STAKE'] as const) {
      expect(() => checkPayloadRules(one, operation, 2), operation)
        .toThrow(expect.objectContaining({ code: 'SINGLE_NODE_COMPARED' }));
    }
    for (const operation of ['CANCEL', 'UNSTAKE', 'CLAIM'] as const) {
      expect(() => checkPayloadRules(one, operation, 2), operation).not.toThrow();
    }
    // A site set up with one node, or two compared out of three, decides as before.
    expect(() => checkPayloadRules(one, 'BUY', 1)).not.toThrow();
    expect(() => checkPayloadRules([node(2, ACTIVE), node(2, ACTIVE)], 'BUY', 3)).not.toThrow();
  });
});

// The v3 upgrade (validator 4c4694322): the same rules hold one version later.
describe('the rule version 3 upgrade', () => {
  const V3_ACTIVE: NodeUpgradeView = { ...ACTIVE, runningVersion: 3, lockedUpgrade: { V: 3, H: 340_000 } };
  const V3_QUIET: NodeUpgradeView = { ...V3_ACTIVE, quietPeriod: true };

  it('builds every payload at rule version 3 once two thirds of the agreeing nodes report it', () => {
    for (const operation of ALL) {
      expect(checkPayloadRules([node(3, V3_ACTIVE), node(3, V3_ACTIVE), node(2, ACTIVE)], operation).ruleVersion,
        operation).toBe(3);
    }
  });

  it('holds LIST, BUY and TRANSFER in the quiet period before v3\'s H, and nothing else', () => {
    for (const operation of ['LIST', 'BUY', 'TRANSFER'] as const) {
      expect(() => checkPayloadRules([node(2, V3_QUIET), node(2, V3_QUIET)], operation), operation)
        .toThrow(expect.objectContaining({ code: 'UPGRADE_QUIET_PERIOD' }));
    }
    expect(checkPayloadRules([node(2, V3_QUIET), node(2, V3_QUIET)], 'CANCEL').ruleVersion).toBe(2);
  });
});
