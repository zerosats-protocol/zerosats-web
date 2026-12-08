import { bitcoinAddressToScriptHex, protocolDestinations } from 'zerosats-validator/consensus/browser';
import type { TransactionSummary } from '../api/types';
import { mintReferralSats } from 'zerosats-validator/consensus/params';
import { ACTIVE_NETWORK } from '../node/network';
import { codedError } from './node-transaction-shared';

export const MINT_TERMS_CHANGED = 'MINT_TERMS_CHANGED';

type MintDraft = {
  outputs?: ReadonlyArray<{ scriptHex?: unknown; sats?: unknown }>;
  paymentChoices?: { selectedTreasurySats?: unknown };
  // "btc-10pct" only: the referrer's share of the payment and where it goes (validator 5dad9c4d3).
  mintReferral?: { paymentSats?: unknown; referralPaidSats?: unknown; referrerPayoutScriptHex?: unknown } | null;
};

function termsChanged(reason: string): never {
  throw codedError(MINT_TERMS_CHANGED, `the MINT payment differs from what was confirmed: ${reason}`);
}

function satsOf(value: unknown): bigint | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  return typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value) ? BigInt(value) : null;
}

function shownScriptHex(address: string): string {
  try {
    return bitcoinAddressToScriptHex(address, ACTIVE_NETWORK).toLowerCase();
  } catch {
    return termsChanged(`the confirmation shows ${address}, which is not an address of this network`);
  }
}

// Audit after C1 (Fable review 2026-11-25): the MINT confirmation prices the shares from the sold shares one node
// reported for display, while the builder prices them from the agreed status view. When the two differ (a stale or
// lying node, or other buyers moving the mint into the next stage), the signed MINT would pay another treasury amount
// than the one confirmed. The draft about to be signed must pay exactly the confirmed treasury and voucher amounts, to
// the addresses shown; otherwise nothing is signed.
export function requireConfirmedMintTerms(summary: TransactionSummary, draft: MintDraft): void {
  const [treasury, voucher] = summary.outputs;
  if (treasury === undefined || voucher === undefined) termsChanged('the confirmation lists no payments');
  if (satsOf(draft.paymentChoices?.selectedTreasurySats) !== treasury.amount) {
    termsChanged(`treasury ${String(draft.paymentChoices?.selectedTreasurySats)} sats, confirmed ${treasury.amount}`);
  }
  // Scripts are compared, not addresses: the reveal also carries outputs that have no address, such as the P2A
  // marker (N1, Fable re-review 2026-11-25: converting every output refused every MINT).
  const rows = (draft.outputs ?? []).map((row) => ({
    sats: satsOf(row.sats),
    scriptHex: typeof row.scriptHex === 'string' ? row.scriptHex.toLowerCase() : null,
  }));
  // Each payment goes to the script consensus requires (protocolDestinations), whether the confirmation shows its
  // address or only a label (L1, Fable review round 3: with a label only the amount was compared).
  const destinations = protocolDestinations(ACTIVE_NETWORK);
  const required = [destinations.treasuryScriptHex, destinations.voucherPayoutScriptHex];
  const referralSats = confirmedReferralSats(draft, treasury.amount, rows, Object.values(destinations));
  [treasury, voucher].forEach((shown, index) => {
    const script = required[index]?.toLowerCase();
    if (!script) termsChanged(`this network has no ${index === 0 ? 'treasury' : 'voucher'} script`);
    if (shown.destinationKind === 'address' && shownScriptHex(shown.destination) !== script) {
      termsChanged(`the confirmation shows ${shown.destination}, which is not the script consensus requires`);
    }
    // "btc-10pct": the confirmed MINT payment P is split, P - r to the treasury and r to the referrer.
    const amount = index === 0 ? shown.amount - referralSats : shown.amount;
    if (!rows.some((row) => row.sats === amount && row.scriptHex === script)) {
      termsChanged(`no output pays ${amount} sats to ${script}`);
    }
  });
}

// The referrer's r of a "btc-10pct" MINT: the share consensus allows of the confirmed payment (mintReferralSats), paid
// by an output to the referrer's script, which is none of the protocol's own. 0 when the MINT pays no referrer.
function confirmedReferralSats(draft: MintDraft, payment: bigint,
  rows: ReadonlyArray<{ sats: bigint | null; scriptHex: string | null }>, protocolScripts: readonly unknown[]): bigint {
  const referral = draft.mintReferral;
  const paid = satsOf(referral?.referralPaidSats);
  if (!referral || paid === 0n) return 0n;
  if (paid === null || satsOf(referral.paymentSats) !== payment) {
    termsChanged('the referral split is not of the confirmed payment');
  }
  if (mintReferralSats(payment).effectiveReferralSats !== paid) termsChanged(`a referral of ${paid} sats is not 10%`);
  const script = typeof referral.referrerPayoutScriptHex === 'string' ? referral.referrerPayoutScriptHex.toLowerCase()
    : null;
  const protocol = protocolScripts.map((value) => (typeof value === 'string' ? value.toLowerCase() : value));
  if (script === null || protocol.includes(script)) termsChanged('the referral pays no referrer script');
  if (!rows.some((row) => row.sats === paid && row.scriptHex === script)) {
    termsChanged(`no output pays the referrer ${paid} sats`);
  }
  return paid;
}
