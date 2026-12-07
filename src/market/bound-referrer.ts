import { bitcoinAddressToScriptHex } from 'zerosats-validator/consensus/browser';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { toBindingMap } from '../referral/referral-binding';
import { loadWalletBrowser } from '../wallet/wallet-browser-loader';

// What a BUY pays as the 5% share for a payer address that may already be bound to a referrer on chain.
export type BoundReferrer =
  | { state: 'unbound' }
  | { state: 'registered'; payoutScriptHex: string }
  // Bound, but the referrer has no payout address (or is the buyer): the validator pays the 5% to the protocol.
  | { state: 'unregistered' }
  | { state: 'unknown' };

export async function readBoundReferrer(input: {
  statusView: Record<string, unknown>;
  payerAddress: string;
  buyerPk: string;
  network: ZsatNetwork;
}): Promise<BoundReferrer> {
  const bindings = input.statusView.referralBindings;
  if (bindings === undefined || bindings === null) return { state: 'unknown' };
  try {
    const payerScriptHex = bitcoinAddressToScriptHex(input.payerAddress, input.network);
    const { referralBindingKeyFromScriptHex, resolveReferral } = await loadWalletBrowser();
    const boundOwnerPk = toBindingMap(bindings).get(referralBindingKeyFromScriptHex(payerScriptHex));
    if (boundOwnerPk === undefined || boundOwnerPk === null) return { state: 'unbound' };
    if (typeof boundOwnerPk !== 'string') return { state: 'unknown' };
    // An empty code makes the validator resolve the bound referrer itself, the same call the BUY builder makes.
    const resolved = resolveReferral({
      statusView: input.statusView, payerScriptHex, referralCode: '', buyerPk: input.buyerPk,
    });
    return resolved ? { state: 'registered', payoutScriptHex: resolved.scriptHex } : { state: 'unregistered' };
  } catch {
    return { state: 'unknown' };
  }
}
