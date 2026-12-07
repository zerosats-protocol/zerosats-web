import { describe, expect, it } from 'vitest';
import { GENESIS_RULE_VERSION } from 'zerosats-validator/consensus/params';
import { minimumStakeForRuleVersion, reportedMinimumStake } from '../src/node/minimum-stake';
import { marketParameters } from '../src/node/network-params';
import { isQuietStakeAmountError, stakeAmountError } from '../src/wallet/stake-amount';
import { UNSUPPORTED_RULE_VERSION } from './helpers/unsupported-rule-version';

// The node page reads the minimum STAKE for the rule version the nodes report (validator 4caffddd8,
// minimumStakeAtomicForRuleVersion) and never assumes the genesis version when none is reported.
describe('minimum stake by rule version', () => {
  it('is 1,000 ZSAT on signet and 100,000 ZSAT on regtest under rule version 1, as before', () => {
    expect(GENESIS_RULE_VERSION).toBe(1);
    expect(minimumStakeForRuleVersion('signet', 1)).toBe(100_000_000_000n);
    expect(minimumStakeForRuleVersion('regtest', 1)).toBe(10_000_000_000_000n);
    expect(minimumStakeForRuleVersion('signet', 1)).toBe(marketParameters('signet').minimumStakeAtomic);
  });

  it('is unknown without a rule version or with one this validator does not know', () => {
    for (const ruleVersion of [undefined, null, '1', -1, 1.5]) {
      expect(minimumStakeForRuleVersion('signet', ruleVersion), String(ruleVersion)).toBeNull();
    }
    expect(minimumStakeForRuleVersion('signet', UNSUPPORTED_RULE_VERSION)).toBeNull();
  });

  it('keeps the same minimum under rule version 2, which changes no number (validator 4f68efee0)', () => {
    expect(minimumStakeForRuleVersion('signet', 2)).toBe(100_000_000_000n);
    expect(minimumStakeForRuleVersion('regtest', 2)).toBe(10_000_000_000_000n);
  });

  it('blocks the STAKE while the minimum is read or unknown, and reports only the unknown one', () => {
    expect(stakeAmountError('1000', 200_000_000_000n, undefined)).toBe('minimumLoading');
    expect(stakeAmountError('1000', 200_000_000_000n, null)).toBe('minimumUnknown');
    expect(isQuietStakeAmountError('minimumLoading')).toBe(true);
    expect(isQuietStakeAmountError('balanceUnavailable')).toBe(true);
    expect(isQuietStakeAmountError('minimumUnknown')).toBe(false);
    expect(stakeAmountError('1000', 200_000_000_000n, 100_000_000_000n)).toBeNull();
  });
});

// The stake page shows what the node computed for the next block's rule version (/status.stats.minimumStakeAtomic),
// so it changes with an upgrade without a new page; the STAKE itself is checked against the agreeing nodes' version.
describe('minimum stake on the stake page', () => {
  it('is the node\'s /status.stats.minimumStakeAtomic: 1,000 ZSAT on signet', () => {
    expect(reportedMinimumStake('100000000000')).toBe(100_000_000_000n);
  });

  it('is unknown when the node reports none or an unreadable one', () => {
    for (const value of [undefined, null, '', '0', '01', '1e9', 100_000_000_000]) {
      expect(reportedMinimumStake(value), String(value)).toBeNull();
    }
  });
});
