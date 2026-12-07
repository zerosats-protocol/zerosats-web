import { describe, expect, it } from 'vitest';
import { checkPayoutScriptRole } from 'zerosats-validator/wallet-browser';
import { payoutRoleCheckFromResult, payoutRoleCheckMessageKey } from '../src/wallet/payout-role-check';

const referrerScript = `5120${'11'.repeat(32)}`;
const stakeScript = `5120${'22'.repeat(32)}`;
const otherScript = `5120${'33'.repeat(32)}`;
// The builders' status view (walletStatusView) holds referrers in a Map keyed by owner.
const statusView = {
  height: 100,
  referrers: new Map([['7', { payoutScriptHex: referrerScript, eligible: true }]]),
  nodes: { stakes: [{ stakeTxid: 'aa'.repeat(32), nodePayoutScriptHex: stakeScript }] },
};

describe('payout role preflight', () => {
  it('refuses a stake payout that is a registered referrer payout, with the validator code', () => {
    const result = checkPayoutScriptRole({ statusView, scriptHex: referrerScript, role: 'stake' });
    expect(payoutRoleCheckFromResult(result)).toEqual({ state: 'refused', code: 'STAKE_PAYOUT_IS_REFERRER_SCRIPT' });
    expect(payoutRoleCheckMessageKey(payoutRoleCheckFromResult(result))).toBe('errors.stakePayoutIsReferrerScript');
  });

  it('refuses a referrer payout that already receives node payouts', () => {
    const result = checkPayoutScriptRole({ statusView, scriptHex: stakeScript, role: 'referrer', ownerId: '8' });
    expect(payoutRoleCheckFromResult(result)).toEqual({ state: 'refused', code: 'PAYOUT_SCRIPT_IN_USE_BY_STAKE' });
    expect(payoutRoleCheckMessageKey(payoutRoleCheckFromResult(result))).toBe('errors.payoutScriptInUseByStake');
  });

  it('allows an address that serves no other role', () => {
    const result = checkPayoutScriptRole({ statusView, scriptHex: otherScript, role: 'stake' });
    expect(payoutRoleCheckFromResult(result)).toEqual({ state: 'ok' });
    expect(payoutRoleCheckMessageKey({ state: 'ok' })).toBeNull();
  });

  it('treats a status view without role lists as unchecked, not as a pass', () => {
    const result = checkPayoutScriptRole({ statusView: { height: 100 }, scriptHex: otherScript, role: 'stake' });
    expect(result).toEqual({ ok: null, code: 'PAYOUT_ROLES_UNAVAILABLE', checked: false });
    expect(payoutRoleCheckFromResult(result)).toEqual({ state: 'unchecked' });
    expect(payoutRoleCheckMessageKey({ state: 'unchecked' })).toBe('errors.payoutRoleUnchecked');
  });
});
