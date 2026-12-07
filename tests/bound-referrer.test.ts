import { beforeAll, describe, expect, it, vi } from 'vitest';
import { bitcoinAddressToScriptHex, encodeReferralCode } from 'zerosats-validator/consensus/browser';
import { NETWORK_MINT_PARAMETERS } from 'zerosats-validator/consensus/params';
import { readBoundReferrer } from '../src/market/bound-referrer';
import { checkCurrentMarketReferralCode } from '../src/market/referral-code';
import { loadWalletBrowser, type WalletBrowser } from '../src/wallet/wallet-browser-loader';

vi.mock('../src/referral/load-own-referral-code', () => ({ loadOwnReferralCode: async () => null }));

const network = 'regtest' as const;
const payerAddress = 'bcrt1pnc76necrfu5jjv786mmf60aj6ydxspr8tls8kdy0uue4naup3dsqrm5ccz';
const buyerPk = '3';
const referrerPk = '1';
const otherReferrerPk = '2';
const payoutScriptHex = `5120${'aa'.repeat(32)}`;
const viewPk = NETWORK_MINT_PARAMETERS.regtest.noReferrerRewardViewPkHex;
const otherCode = encodeReferralCode({ network, ownerPk: otherReferrerPk, viewPk });

let walletBrowser: WalletBrowser;
let bindingKey: string;

beforeAll(async () => {
  walletBrowser = await loadWalletBrowser();
  walletBrowser.setWalletNetwork(network);
  bindingKey = walletBrowser.referralBindingKeyFromScriptHex(bitcoinAddressToScriptHex(payerAddress, network));
});

function statusView(bound: string | null, referrerRecord: Record<string, unknown> | null) {
  const referrers = new Map<string, Record<string, unknown>>();
  if (referrerRecord) referrers.set(referrerPk, referrerRecord);
  referrers.set(otherReferrerPk, { eligible: true, payoutScriptHex: `5120${'bb'.repeat(32)}` });
  return {
    height: 500,
    referrers,
    referralBindings: new Map<string, string>(bound === null ? [] : [[bindingKey, bound]]),
  };
}
const registeredReferrer = { eligible: true, payoutScriptHex, registrationHeight: 10 };

describe('bound referrer of a BUY payer address', () => {
  it('reports the registered payout script of the bound referrer', async () => {
    expect(await readBoundReferrer({ statusView: statusView(referrerPk, registeredReferrer), payerAddress,
      buyerPk, network })).toEqual({ state: 'registered', payoutScriptHex });
  });

  it('reports a bound referrer without a payout address as unregistered', async () => {
    expect(await readBoundReferrer({ statusView: statusView(referrerPk, { eligible: true }), payerAddress,
      buyerPk, network })).toEqual({ state: 'unregistered' });
  });

  it('reports an address without a binding as unbound', async () => {
    expect(await readBoundReferrer({ statusView: statusView(null, registeredReferrer), payerAddress,
      buyerPk, network })).toEqual({ state: 'unbound' });
  });

  it('reports unknown when the status view has no bindings', async () => {
    expect(await readBoundReferrer({ statusView: { referrers: new Map() }, payerAddress, buyerPk, network }))
      .toEqual({ state: 'unknown' });
  });

  it('fixes the referrer to the bound one and ignores any typed code', async () => {
    const check = await checkCurrentMarketReferralCode({
      code: otherCode, network, statusView: statusView(referrerPk, registeredReferrer), payerAddress, buyerPk,
    });
    expect(check).toEqual({ status: 'available', payoutScriptHex, bound: 'registered' });
  });

  it('shows the 5% recipient the BUY builder pays', async () => {
    const view = statusView(referrerPk, registeredReferrer);
    const check = await checkCurrentMarketReferralCode({ code: '', network, statusView: view, payerAddress, buyerPk });
    const payerScriptHex = bitcoinAddressToScriptHex(payerAddress, network);
    const builderChoice = walletBrowser.resolveReferral({
      statusView: view, payerScriptHex, referralCode: '', buyerPk,
    });
    expect(check.payoutScriptHex).toBe(builderChoice?.scriptHex);
    expect(check.payoutScriptHex).toBe(payoutScriptHex);
  });

  it('marks a bound but unregistered referrer so the 5% goes to the protocol', async () => {
    const check = await checkCurrentMarketReferralCode({
      code: '', network, statusView: statusView(referrerPk, { eligible: true }), payerAddress, buyerPk,
    });
    expect(check).toEqual({ status: 'available', payoutScriptHex: '', bound: 'unregistered' });
  });

  it('blocks the BUY when the binding cannot be read', async () => {
    const check = await checkCurrentMarketReferralCode({
      code: '', network, statusView: { referrers: new Map() }, payerAddress, buyerPk,
    });
    expect(check).toEqual({ status: 'unverified', payoutScriptHex: '' });
  });

  it('lets an unbound address use the typed code', async () => {
    const check = await checkCurrentMarketReferralCode({
      code: otherCode, network, statusView: statusView(null, registeredReferrer), payerAddress, buyerPk,
    });
    expect(check.status).toBe('available');
    expect(check.bound).toBeUndefined();
    expect(check.payoutScriptHex).toBe(`5120${'bb'.repeat(32)}`);
  });
});
