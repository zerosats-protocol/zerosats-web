import { lotAmountSats } from 'zerosats-validator/price-ticks';
import type { TransactionSummary } from '../api/types';
import { getValidatorMarketBuyQuote } from '../market/market-policy';
import { getNoReferrerPayoutAvailability } from '../market/no-referrer-payout';
import { codedError } from './node-transaction-shared';
import { findBuyableLot, findListing, type BuySelection, type RecordValue } from './verify-buy-shared';

export const BUY_TERMS_CHANGED = 'BUY_TERMS_CHANGED';

function termsChanged(reason: string): never {
  throw codedError(BUY_TERMS_CHANGED, `the lots' terms changed since the BUY was confirmed: ${reason}`);
}

function atomicOf(value: unknown): bigint | null {
  return typeof value === 'string' && /^[1-9][0-9]*$/.test(value) ? BigInt(value) : null;
}

function unitPriceOf(value: unknown): number | null {
  const price = typeof value === 'string' && /^[1-9][0-9]*$/.test(value) ? Number(value) : value;
  return typeof price === 'number' && Number.isSafeInteger(price) && price > 0 ? price : null;
}

// C1 (Fable review 2026-11-25): the confirmation was built from the market ladder, which one node can misstate. A lot
// shown as "1,000 ZSAT at 15" that is really "10 ZSAT at 1,500" costs the same sats, so the wallet popup looks right
// while the buyer receives 10 ZSAT. Before the BUY is built, the lots it takes are read from the proven status view
// and every amount the confirmation showed is derived again from them: each lot's ZSAT and unit price, the total
// ZSAT, the total price, and every payment the BUY makes (seller, node, referrer or protocol, anchor refunds).
// Anything that differs stops the BUY before it is built: nothing is signed or sent.
export function requireConfirmedBuyTerms(
  summary: TransactionSummary,
  selection: readonly BuySelection[],
  provenStatusView: RecordValue,
  // The referrer's payout script as the transaction path read it ('' without a referrer).
  referrerPayoutScriptHex: string,
  // Scan v2, item 8: the listing heights that ordered the lots by age (buy-lot-recheck.ts), by `${txid}:${lotIndex}`.
  // A proven lot listed at another height was put in the wrong place by the nodes: the BUY stops for a new selection.
  listedHeights: ReadonlyMap<string, number | null> = new Map(),
): void {
  const confirmedValues = summary.marketLotValuesAtomic ?? [];
  const confirmedPrice = summary.marketPriceSatsPerZsat;
  if (confirmedValues.length !== selection.length || confirmedPrice === undefined
    || summary.marketAmountAtomic === undefined || summary.marketGrossSats === undefined) {
    termsChanged('the confirmation does not list each lot, the price and the totals');
  }
  const lotGrossSats: bigint[] = [];
  let amountAtomic = 0n;
  selection.forEach(({ listingTxid, lotIndex }, index) => {
    const lot = findBuyableLot(findListing(provenStatusView, listingTxid), lotIndex);
    const valueAtomic = atomicOf(lot.valueAtomic);
    const unitPrice = unitPriceOf(lot.unitPriceSats);
    if (valueAtomic === null || unitPrice === null) termsChanged(`lot ${listingTxid}:${lotIndex} has no valid terms`);
    const orderedAt = listedHeights.get(`${listingTxid}:${lotIndex}`);
    if (typeof orderedAt === 'number' && lot.listedHeight !== orderedAt) {
      termsChanged(`lot ${listingTxid}:${lotIndex} was listed at ${String(lot.listedHeight)}, not ${orderedAt}`);
    }
    if (valueAtomic !== atomicOf(confirmedValues[index]) || BigInt(unitPrice) !== confirmedPrice) {
      termsChanged(`lot ${listingTxid}:${lotIndex} is ${valueAtomic} atomic at ${unitPrice} sats/ZSAT, confirmed `
        + `${confirmedValues[index]} at ${confirmedPrice}`);
    }
    amountAtomic += valueAtomic;
    lotGrossSats.push(lotAmountSats(unitPrice, valueAtomic));
  });
  const grossSats = lotGrossSats.reduce((sum, sats) => sum + sats, 0n);
  if (amountAtomic !== summary.marketAmountAtomic || grossSats !== summary.marketGrossSats) {
    termsChanged(`the lots add up to ${amountAtomic} atomic for ${grossSats} sats, confirmed `
      + `${summary.marketAmountAtomic} for ${summary.marketGrossSats}`);
  }
  const quote = getValidatorMarketBuyQuote({ lotGrossSats, hasReferrer: referrerPayoutScriptHex !== '' });
  const noReferrer = getNoReferrerPayoutAvailability();
  // The referrer's and the protocol's share are the same sats; the script they go to tells them apart.
  const payeeScript = (role: string) => (role === 'referrer' ? referrerPayoutScriptHex
    : role === 'no_referrer' && noReferrer.available ? noReferrer.scriptHex : undefined);
  const shown = summary.outputs;
  const differs = quote.outputs.length !== shown.length || quote.outputs.some((output, index) => {
    const script = payeeScript(output.role);
    return output.sats !== shown[index].amount
      || (script !== undefined && script.toLowerCase() !== shown[index].destination.toLowerCase());
  });
  if (differs) {
    termsChanged(`the BUY pays ${quote.outputs.map((output) => `${output.role} ${output.sats}`).join(', ')} sats, `
      + `confirmed ${shown.map((output) => output.amount).join(', ')}`);
  }
}

// N6 (Fable re-review 2026-11-25): the payee scripts above are compared with what the transaction path read; the
// draft about to be signed is compared too. Every output the confirmation showed by its script (the referrer's or
// the protocol's share) must be in the draft's outputs (buildBuy outputCheck), to that script and for those sats.
export function requireBuyDraftPayees(summary: TransactionSummary, outputCheck: unknown): void {
  const rows = (Array.isArray(outputCheck) ? outputCheck : []).flatMap((row: unknown) => {
    const { scriptHex, sats } = (row ?? {}) as { scriptHex?: unknown; sats?: unknown };
    return typeof scriptHex === 'string' && Number.isSafeInteger(sats)
      ? [{ scriptHex: scriptHex.toLowerCase(), sats: BigInt(sats as number) }] : [];
  });
  for (const shown of summary.outputs.filter((output) => output.destinationKind === 'script')) {
    const script = shown.destination.toLowerCase();
    if (!rows.some((row) => row.scriptHex === script && row.sats === shown.amount)) {
      termsChanged(`the BUY draft does not pay ${shown.amount} sats to ${script}`);
    }
  }
}

// The draft's payees first, then the consensus check on its outputs (verify-buy verifyBuyOutputs).
export async function checkedBuyDraft(
  summary: TransactionSummary, draft: { outputCheck?: unknown }, verifyOutputs: () => Promise<void>,
): Promise<void> {
  requireBuyDraftPayees(summary, draft.outputCheck);
  await verifyOutputs();
}
