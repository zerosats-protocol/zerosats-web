import { REFERRER_FEE_BPS } from 'zerosats-validator/consensus/params';

import type { MarketReferralCheck } from './referral-code';

export function getReferrerPayoutDisclosure(check: MarketReferralCheck) {
  if (check.status !== 'available' || check.payoutScriptHex) return null;
  return {
    messageKey: 'market.referrerPayoutUnregistered',
    percent: REFERRER_FEE_BPS / 100,
  };
}
