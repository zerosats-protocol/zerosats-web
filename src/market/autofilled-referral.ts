import type { MarketReferralCheck, MarketReferralCodeStatus } from './referral-code';

// A code the buyer did not type (taken from a link or from storage) never blocks a BUY. When it is unusable the BUY
// goes without a code. Statuses that only say "not yet known" (checking, unverified) are kept: the BUY must wait.
const KEPT_WHEN_AUTOFILLED: readonly MarketReferralCodeStatus[] = ['empty', 'checking', 'available', 'unverified'];

export function applyAutofilledReferral(input: { code: string; autofilled: boolean; check: MarketReferralCheck }): {
  code: string;
  check: MarketReferralCheck;
} {
  if (!input.autofilled || KEPT_WHEN_AUTOFILLED.includes(input.check.status)) {
    return { code: input.code, check: input.check };
  }
  return { code: '', check: { status: 'empty', payoutScriptHex: '' } };
}
