import { decodeReferralCode } from 'zerosats-validator/consensus/browser';
import { ACTIVE_NETWORK } from '../node/network';
import { codedError } from './node-transaction-shared';

// The owner key a referral code names, which the BUY proof must cover; undefined when the buyer typed no code.
export function referralOwnerPk(code: string): string | undefined {
  if (code.trim() === '') return undefined;
  try {
    return decodeReferralCode(code, ACTIVE_NETWORK).ownerPk;
  } catch {
    throw codedError('BUY_REFERRAL_INVALID_FORMAT', 'referral code cannot be decoded');
  }
}
