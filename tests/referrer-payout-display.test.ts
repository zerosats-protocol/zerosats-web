import { describe, expect, it } from 'vitest';
import { REFERRER_FEE_BPS } from 'zerosats-validator/consensus/params';
import { getReferrerPayoutDisclosure } from '../src/market/referrer-payout-display';

describe('referrer payout disclosure', () => {
  it('shows the unregistered wording and validator-derived percentage', () => {
    expect(getReferrerPayoutDisclosure({ status: 'available', payoutScriptHex: '' })).toEqual({
      messageKey: 'market.referrerPayoutUnregistered',
      percent: 5,
    });
    expect(REFERRER_FEE_BPS).toBe(500);
  });

  it('does not show a disclosure when the validator selects a registered script', () => {
    expect(getReferrerPayoutDisclosure({ status: 'available', payoutScriptHex: '5120aa' })).toBeNull();
  });

  it('hides payout wording while the referral code is unverified', () => {
    expect(getReferrerPayoutDisclosure({ status: 'unverified', payoutScriptHex: '' })).toBeNull();
  });
});
