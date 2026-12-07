import { bitcoinAddressToScriptHex, protocolDestinations } from 'zerosats-validator/consensus/browser';
import type { TransactionSummary } from '../api/types';
import { ACTIVE_NETWORK } from '../node/network';
import { codedError } from './node-transaction-shared';

export const MINT_TERMS_CHANGED = 'MINT_TERMS_CHANGED';

type MintDraft = {
  outputs?: ReadonlyArray<{ scriptHex?: unknown; sats?: unknown }>;
  paymentChoices?: { selectedTreasurySats?: unknown };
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
  [treasury, voucher].forEach((shown, index) => {
    const script = required[index]?.toLowerCase();
    if (!script) termsChanged(`this network has no ${index === 0 ? 'treasury' : 'voucher'} script`);
    if (shown.destinationKind === 'address' && shownScriptHex(shown.destination) !== script) {
      termsChanged(`the confirmation shows ${shown.destination}, which is not the script consensus requires`);
    }
    if (!rows.some((row) => row.sats === shown.amount && row.scriptHex === script)) {
      termsChanged(`no output pays ${shown.amount} sats to ${script}`);
    }
  });
}
