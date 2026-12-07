import { afterEach, describe, expect, it } from 'vitest';
import type { OwnReferralSelection } from '../src/referral/load-own-referral-code';
import { referralNeedsAttention } from '../src/referral/referral-attention';
import {
  clearPendingReferrerRegistration, setPendingReferrerRegistration,
} from '../src/wallet/pending-referrer-registration';

const script = `5120${'11'.repeat(32)}`;
const identity = (ownerPk: string, payoutScriptHex: string | null) => (
  { code: `rzref1-${ownerPk}`, ownerPk, keyIndex: 0, payoutScriptHex });
const selection = (identities: ReturnType<typeof identity>[]) => (
  { ...identities[0], identities } as unknown as NonNullable<OwnReferralSelection>);

describe('referral entry tag in the wallet panel', () => {
  afterEach(() => clearPendingReferrerRegistration('a'));

  it('is off without identities and when every identity has a payout address', () => {
    expect(referralNeedsAttention(undefined)).toBe(false);
    expect(referralNeedsAttention(null)).toBe(false);
    expect(referralNeedsAttention(selection([identity('a', script), identity('b', script)]))).toBe(false);
  });

  it('is on when any identity has no payout address', () => {
    expect(referralNeedsAttention(selection([identity('a', script), identity('b', null)]))).toBe(true);
  });

  it('is on while a registration waits for its confirmation', () => {
    const registered = selection([identity('a', script)]);
    setPendingReferrerRegistration({ ownerPk: 'a', scriptHex: script, txid: 'cc'.repeat(32) });
    expect(referralNeedsAttention(registered)).toBe(true);
  });
});
