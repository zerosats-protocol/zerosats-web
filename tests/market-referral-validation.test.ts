import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NETWORK_MINT_PARAMETERS } from 'zerosats-validator/consensus/params';
import { encodeReferralCode, encodeZsatAddress } from 'zerosats-validator/consensus/browser';

const mocks = vi.hoisted(() => ({
  binding: vi.fn(),
  resolve: vi.fn(),
  loadOwn: vi.fn(),
}));

vi.mock('../src/referral/referral-binding', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/referral/referral-binding')>(),
  checkReferralBinding: (...args: unknown[]) => mocks.binding(...args),
}));
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: async () => ({ resolveReferral: (...args: unknown[]) => mocks.resolve(...args) }),
}));
vi.mock('../src/referral/load-own-referral-code', () => ({
  loadOwnReferralCode: (...args: unknown[]) => mocks.loadOwn(...args),
}));

import { canUseMarketReferralCode, checkCurrentMarketReferralCode,
  checkMarketReferralCode, getMarketReferralCodeStatus } from '../src/market/referral-code';

const network = 'regtest' as const;
const viewPk = NETWORK_MINT_PARAMETERS.regtest.noReferrerRewardViewPkHex;
const code = encodeReferralCode({ network, ownerPk: '1', viewPk });
const payerAddress = 'bcrt1pnc76necrfu5jjv786mmf60aj6ydxspr8tls8kdy0uue4naup3dsqrm5ccz';
const input = {
  code, network, payerAddress, buyerPk: '3', ownReferralOwnerPk: null,
  statusView: { referrers: new Map([['1', { eligible: true, payoutScriptHex: '5120aa' }]]),
    referralBindings: new Map() },
};

describe('market BUY referral validation', () => {
  beforeEach(() => {
    mocks.binding.mockReset().mockResolvedValue('unbound');
    mocks.resolve.mockReset().mockReturnValue({ ownerPk: '1', scriptHex: '5120aa' });
    mocks.loadOwn.mockReset().mockResolvedValue(null);
  });

  it('accepts an eligible code from Map and object referrers with the validator payout script', async () => {
    expect(await checkMarketReferralCode(input)).toEqual({ status: 'available', payoutScriptHex: '5120aa' });
    expect(await checkMarketReferralCode({ ...input, statusView: {
      ...input.statusView, referrers: { '1': { eligible: true, payoutScriptHex: '5120aa' } },
    } })).toEqual({ status: 'available', payoutScriptHex: '5120aa' });
  });

  it('rejects invalid format and a ZSAT payment address', async () => {
    expect(await checkMarketReferralCode({ ...input, code: 'wrong' }))
      .toEqual({ status: 'invalid-format', payoutScriptHex: '' });
    const address = encodeZsatAddress({ network, ownerPk: '1', viewPk });
    expect(await checkMarketReferralCode({ ...input, code: address }))
      .toEqual({ status: 'address-not-code', payoutScriptHex: '' });
    expect(getMarketReferralCodeStatus(payerAddress, network)).toBe('address-not-code');
    expect(getMarketReferralCodeStatus(encodeZsatAddress({ network: 'signet', ownerPk: '1', viewPk }),
      network)).toBe('address-not-code');
  });

  it('rejects missing and ineligible records', async () => {
    expect((await checkMarketReferralCode({ ...input, statusView: {
      ...input.statusView, referrers: new Map(),
    } })).status).toBe('not-eligible');
    expect((await checkMarketReferralCode({ ...input, statusView: {
      ...input.statusView, referrers: { '1': { eligible: false } },
    } })).status).toBe('not-eligible');
    expect((await checkMarketReferralCode({ ...input, statusView: {
      ...input.statusView, referrers: { '1': { eligible: true } },
    } })).status).toBe('referrer-unregistered');
  });

  it('uses the validator no-referrer payout when a bound referrer has no payout script', async () => {
    mocks.binding.mockResolvedValue('same-referrer');
    mocks.resolve.mockReturnValue(null);
    expect(await checkMarketReferralCode({ ...input, statusView: {
      ...input.statusView, referrers: { '1': { eligible: true } },
    } })).toEqual({ status: 'available', payoutScriptHex: '' });
  });

  it('rejects the buyer’s own code and another payer binding', async () => {
    expect((await checkMarketReferralCode({ ...input, ownReferralOwnerPk: '1' })).status).toBe('own-code');
    mocks.binding.mockResolvedValue('other-referrer');
    expect((await checkMarketReferralCode(input)).status).toBe('bound-to-other');
    expect(mocks.resolve).not.toHaveBeenCalled();
  });

  it('reports unreadable state and only enables empty or available codes', async () => {
    mocks.loadOwn.mockRejectedValue(new Error('node unavailable'));
    expect((await checkCurrentMarketReferralCode(input)).status).toBe('unverified');
    expect((await checkMarketReferralCode({ ...input, statusView: {
      ...input.statusView, referralBindings: null,
    } })).status).toBe('unverified');
    expect(canUseMarketReferralCode('empty')).toBe(true);
    expect(canUseMarketReferralCode('available')).toBe(true);
    for (const status of ['checking', 'invalid-format', 'address-not-code', 'not-eligible',
      'referrer-unregistered',
      'own-code', 'bound-to-other', 'unverified'] as const) {
      expect(canUseMarketReferralCode(status)).toBe(false);
    }
  });
});
