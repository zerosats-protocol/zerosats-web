import { describe, expect, it } from 'vitest';
import { shouldBlockReferralBinding, referralBindingUnknownNotice } from '../src/referral/referral-binding';
import { shouldKeepReferralFieldOpen } from '../src/referral/ReferralNotices';
import { getMarketReferralCodeStatus, canUseMarketReferralCode } from '../src/market/referral-code';
import { effectiveReferralBindingStatus } from '../src/referral/use-referral-binding-status';

describe('referral review regressions', () => {
  it('blocks a coded BUY until binding is known, but leaves uncoded BUY available', () => {
    expect(shouldBlockReferralBinding('BUY', 'unknown', 'friend-code')).toBe(true);
    expect(shouldBlockReferralBinding('BUY', 'unknown', '')).toBe(false);
    expect(shouldBlockReferralBinding('BUY', 'unbound', 'friend-code')).toBe(false);
    expect(shouldBlockReferralBinding('MINT', 'unknown', 'friend-code')).toBe(false);
  });

  it('provides explicit English and Chinese binding notices', () => {
    expect(referralBindingUnknownNotice('en')).toBe('Unable to check referral binding. Please try again later.');
    expect(referralBindingUnknownNotice('zh-CN')).toBe('无法核对引荐绑定，请稍后重试。');
  });

  it('returns unknown immediately when the wallet address or code changes', () => {
    const checked = { code: 'friend-code', address: 'address-one', status: 'unbound' as const };
    expect(effectiveReferralBindingStatus(checked, 'friend-code', 'address-one')).toBe('unbound');
    expect(effectiveReferralBindingStatus(checked, 'friend-code', 'address-two')).toBe('unknown');
    expect(effectiveReferralBindingStatus(checked, 'other-code', 'address-one')).toBe('unknown');
  });

  it('rejects an invalid BUY referral code before it can submit', () => {
    expect(getMarketReferralCodeStatus('own-code', 'regtest')).toBe('invalid-format');
    expect(canUseMarketReferralCode('invalid-format')).toBe(false);
  });

  it('opens a prefilled Mint referral field and keeps an opened field open after clearing', () => {
    expect(shouldKeepReferralFieldOpen(false, 'stored-code')).toBe(true);
    expect(shouldKeepReferralFieldOpen(true, '')).toBe(true);
    expect(shouldKeepReferralFieldOpen(false, '')).toBe(false);
  });

  it('keeps an opened BUY referral field open after its code is deleted', () => {
    expect(shouldKeepReferralFieldOpen(true, '')).toBe(true);
  });
});
