import type { OwnReferralSelection } from './load-own-referral-code';
import { getPendingReferrerRegistration } from '../wallet/pending-referrer-registration';

// The wallet panel tags its referral entry when one of the wallet's referral identities has no payout address yet, or
// when a registration is already waiting for its confirmation.
export function referralNeedsAttention(selection: OwnReferralSelection | undefined): boolean {
  if (!selection) return false;
  return selection.identities.some((identity) => identity.payoutScriptHex === null
    || getPendingReferrerRegistration(identity.ownerPk) !== null);
}
