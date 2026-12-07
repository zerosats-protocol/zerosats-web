import { describe, expect, it } from 'vitest';
import { getNoReferrerRewardAddress } from '../src/validator/no-referrer-reward-address';
import { getReferralRewardText } from '../src/mint/referral-reward-display';
import { ATOMIC_PER_ZSAT, REFERRAL_REWARD_ATOMIC_PER_SHARE } from 'zerosats-validator/consensus/params';

describe('no-referrer reward address compatibility', () => {
  it('returns null when the validator field is missing', () => {
    expect(getNoReferrerRewardAddress('regtest', { regtest: {} })).toBeNull();
  });

  it('returns null when the validator field is null', () => {
    expect(getNoReferrerRewardAddress('regtest', {
      regtest: { noReferrerRewardAddress: null },
    })).toBeNull();
  });

  it('returns a configured privacy address', () => {
    const address = 'rzsat1privacyaddress';
    expect(getNoReferrerRewardAddress('regtest', {
      regtest: { noReferrerRewardAddress: address },
    })).toBe(address);
  });

  it('never returns a Bitcoin address', () => {
    expect(getNoReferrerRewardAddress('regtest', {
      regtest: { noReferrerRewardAddress: 'bcrt1bitcoinaddress' },
    })).toBeNull();
  });
});

describe('referral reward display', () => {
  it('shows the validator reward per share as a whole number of ZSAT', () => {
    const rewardZsat = REFERRAL_REWARD_ATOMIC_PER_SHARE / ATOMIC_PER_ZSAT;
    expect(REFERRAL_REWARD_ATOMIC_PER_SHARE % ATOMIC_PER_ZSAT).toBe(0n);
    expect(getReferralRewardText()).toBe(rewardZsat.toLocaleString('en'));
    expect(getReferralRewardText()).not.toContain('.');
  });
});
