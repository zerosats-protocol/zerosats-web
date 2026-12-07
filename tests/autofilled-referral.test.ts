import { describe, expect, it } from 'vitest';
import { applyAutofilledReferral } from '../src/market/autofilled-referral';
import type { MarketReferralCheck, MarketReferralCodeStatus } from '../src/market/referral-code';

const check = (status: MarketReferralCodeStatus): MarketReferralCheck => ({ status, payoutScriptHex: '' });
const quiet = { code: '', check: { status: 'empty', payoutScriptHex: '' } };

describe('autofilled referral code', () => {
  it.each(['invalid-format', 'address-not-code', 'not-eligible', 'referrer-unregistered', 'own-code',
    'bound-to-other'] as const)('drops a code from a link that is %s and buys without it', (status) => {
    expect(applyAutofilledReferral({ code: 'from-link', autofilled: true, check: check(status) })).toEqual(quiet);
  });

  it.each(['empty', 'checking', 'available', 'unverified'] as const)(
    'keeps a code from a link while it is %s', (status) => {
      expect(applyAutofilledReferral({ code: 'from-link', autofilled: true, check: check(status) }))
        .toEqual({ code: 'from-link', check: check(status) });
    });

  it('still reports a typed code that is not usable', () => {
    expect(applyAutofilledReferral({ code: 'typed', autofilled: false, check: check('not-eligible') }))
      .toEqual({ code: 'typed', check: check('not-eligible') });
  });
});
