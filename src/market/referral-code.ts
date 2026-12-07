import { bitcoinAddressToScriptHex, decodeReferralCode } from 'zerosats-validator/consensus/browser';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { isOwnReferralCode, validateReferralCode } from '../referral/referral-code';
import { checkReferralBinding, shouldBlockReferralBinding } from '../referral/referral-binding';
import { findReferrerRecord, isReferrerTable } from '../referral/referrer-record';
import { readBoundReferrer } from './bound-referrer';
import { loadWalletBrowser } from '../wallet/wallet-browser-loader';

export type MarketReferralCodeStatus = 'empty' | 'checking' | 'available' | 'invalid-format'
  | 'address-not-code' | 'not-eligible' | 'referrer-unregistered' | 'own-code' | 'bound-to-other' | 'unverified';

// bound is set when the payer address is already bound on chain: the code is then fixed to that referrer.
export type MarketReferralCheck = {
  status: MarketReferralCodeStatus;
  payoutScriptHex: string;
  bound?: 'registered' | 'unregistered';
};

export function canUseMarketReferralCode(status: MarketReferralCodeStatus): boolean {
  return status === 'empty' || status === 'available';
}

export function getMarketReferralCodeStatus(code: string, network: ZsatNetwork): MarketReferralCodeStatus {
  if (!code.trim()) return 'empty';
  const formatError = validateReferralCode(code, network);
  if (formatError === 'payment-address') return 'address-not-code';
  if (formatError === 'invalid') return 'invalid-format';
  return 'checking';
}

export async function checkMarketReferralCode(input: {
  code: string;
  network: ZsatNetwork;
  statusView: Record<string, unknown>;
  payerAddress: string;
  buyerPk: string;
  ownReferralOwnerPk: string | null;
}): Promise<MarketReferralCheck> {
  const status = getMarketReferralCodeStatus(input.code, input.network);
  if (status !== 'checking') return { status, payoutScriptHex: '' };
  const code = input.code.trim();
  const { ownerPk } = decodeReferralCode(code, input.network);
  if (!isReferrerTable(input.statusView.referrers)) {
    return { status: 'unverified', payoutScriptHex: '' };
  }
  const record = findReferrerRecord(input.statusView.referrers, ownerPk);
  if (record?.eligible !== true) {
    return { status: 'not-eligible', payoutScriptHex: '' };
  }
  if (isOwnReferralCode(code, input.ownReferralOwnerPk, input.network)) {
    return { status: 'own-code', payoutScriptHex: '' };
  }
  if (!input.payerAddress) return { status: 'unverified', payoutScriptHex: '' };
  if (input.statusView.referralBindings === undefined || input.statusView.referralBindings === null) {
    return { status: 'unverified', payoutScriptHex: '' };
  }
  const binding = await checkReferralBinding(
    input.payerAddress, code, input.statusView.referralBindings, input.network,
  );
  if (shouldBlockReferralBinding('BUY', binding, code)) {
    const blockedStatus = binding === 'other-referrer' ? 'bound-to-other' : 'unverified';
    return { status: blockedStatus, payoutScriptHex: '' };
  }
  if (binding === 'unbound' && !(record as { payoutScriptHex?: unknown }).payoutScriptHex) {
    return { status: 'referrer-unregistered', payoutScriptHex: '' };
  }
  try {
    const payerScriptHex = bitcoinAddressToScriptHex(input.payerAddress, input.network);
    const { resolveReferral } = await loadWalletBrowser();
    const resolved = resolveReferral({
      statusView: input.statusView, payerScriptHex, referralCode: code, buyerPk: input.buyerPk,
    });
    return { status: 'available', payoutScriptHex: resolved?.scriptHex ?? '' };
  } catch (error) {
    if (error instanceof Error && error.message === 'self-referral is not allowed') {
      return { status: 'own-code', payoutScriptHex: '' };
    }
    return { status: 'unverified', payoutScriptHex: '' };
  }
}

export async function checkCurrentMarketReferralCode(input: {
  code: string;
  network: ZsatNetwork;
  statusView: Record<string, unknown>;
  payerAddress: string;
  buyerPk: string;
}): Promise<MarketReferralCheck> {
  const bound = await readBoundReferrer(input);
  if (bound.state === 'registered') {
    return { status: 'available', payoutScriptHex: bound.payoutScriptHex, bound: 'registered' };
  }
  if (bound.state === 'unregistered') return { status: 'available', payoutScriptHex: '', bound: 'unregistered' };
  if (bound.state === 'unknown') return { status: 'unverified', payoutScriptHex: '' };
  const initial = getMarketReferralCodeStatus(input.code, input.network);
  if (initial !== 'checking') return { status: initial, payoutScriptHex: '' };
  try {
    const { loadOwnReferralCode } = await import('../referral/load-own-referral-code');
    const own = await loadOwnReferralCode(input.network);
    return checkMarketReferralCode({ ...input, ownReferralOwnerPk: own?.ownerPk ?? null });
  } catch {
    return { status: 'unverified', payoutScriptHex: '' };
  }
}
