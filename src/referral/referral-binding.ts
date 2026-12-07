import { bitcoinAddressToScriptHex, decodeReferralCode } from 'zerosats-validator/consensus/browser';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { loadWalletBrowser } from '../wallet/wallet-browser-loader';

export type ReferralBindingResult = 'unbound' | 'same-referrer' | 'other-referrer' | 'unknown';
export function shouldBlockReferralBinding(
  action: 'BUY' | 'MINT',
  status: ReferralBindingResult,
  code = '',
): boolean {
  return action === 'BUY' && (status === 'other-referrer' || (status === 'unknown' && Boolean(code.trim())));
}

export function referralBindingUnknownNotice(locale: string): string {
  return locale === 'zh-CN' ? '无法核对引荐绑定，请稍后重试。'
    : 'Unable to check referral binding. Please try again later.';
}

// The status view carries the bindings as a Map, an array of pairs or a plain object, depending on the source.
export function toBindingMap(referralBindings: unknown): Map<string, unknown> {
  if (referralBindings instanceof Map) return referralBindings;
  if (Array.isArray(referralBindings)) return new Map(referralBindings as [string, unknown][]);
  if (referralBindings && typeof referralBindings === 'object') return new Map(Object.entries(referralBindings));
  return new Map();
}

export async function checkReferralBinding(
  address: string,
  code: string,
  referralBindings: unknown,
  network: ZsatNetwork,
): Promise<ReferralBindingResult> {
  try {
    const { ownerPk } = decodeReferralCode(code, network);
    const scriptHex = bitcoinAddressToScriptHex(address, network);
    const { referralBindingKeyFromScriptHex } = await loadWalletBrowser();
    const bindingKey = referralBindingKeyFromScriptHex(scriptHex);
    const bindings = toBindingMap(referralBindings);
    const referrerPk = bindings.get(bindingKey);
    if (referrerPk === undefined) return 'unbound';
    if (typeof referrerPk !== 'string') return 'unknown';
    return referrerPk.toLowerCase() === ownerPk.toLowerCase() ? 'same-referrer' : 'other-referrer';
  } catch {
    return 'unknown';
  }
}
