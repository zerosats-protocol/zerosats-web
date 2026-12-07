// A CLAIM that registers or changes a referrer payout script binds the referrer's payoutSeq into its proof, so the
// wallet reads it from up to three agreeing nodes first (validator 85df96acc, readAgreedReferrerPayoutSeq). The nodes
// are asked for their whole /status-view; the owner is looked up locally and never sent.
import type { NodeEndpoint } from '../api/node-client';
import { loadWalletBrowser, type WalletBrowser } from './wallet-browser-loader';

export type ConfirmedPayoutSeq = Awaited<ReturnType<WalletBrowser['readAgreedReferrerPayoutSeq']>>;

export async function confirmReferrerPayoutSeq(
  endpoints: readonly NodeEndpoint[],
  ownerId: string,
): Promise<ConfirmedPayoutSeq> {
  const walletBrowser = await loadWalletBrowser();
  // Node disagreements carry their code (REFERRER_PAYOUT_SEQ_MISMATCH, NODE_STATE_ROOT_MISMATCH, …) for the copy.
  const confirmed = await walletBrowser.readAgreedReferrerPayoutSeq({
    endpoints: [...endpoints],
    ownerId,
    // A plain function: a browser's fetch throws "Illegal invocation" when called as a method of another object.
    fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init),
  });
  // Validator a4fdc41c5: when several nodes were asked and only one answered comparably, one node alone would set the
  // payoutSeq the CLAIM proof binds; this page builds nothing on that, as for a trade (payload-rule-version.ts).
  if (!confirmed.tradeable) {
    throw Object.assign(new Error('only one of the asked nodes confirmed the payoutSeq'),
      { code: 'REFERRER_PAYOUT_SEQ_UNCONFIRMED' });
  }
  return confirmed;
}
