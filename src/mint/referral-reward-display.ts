import { REFERRAL_REWARD_ATOMIC_PER_SHARE } from 'zerosats-validator/consensus/params';
import { formatAtomicZsat } from '../market/format-atomic-zsat';

// The referral reward per share is a whole number of ZSAT (validator constant), shown as it is: "1,000".
export function getReferralRewardText(): string {
  return formatAtomicZsat(REFERRAL_REWARD_ATOMIC_PER_SHARE.toString());
}
