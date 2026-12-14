import { describe, expect, it } from 'vitest';
import type { TransactionSummary } from '../src/api/types';
import { createBuySummary, type MarketActionCopy } from '../src/market/transaction-summaries';
import { replaceTakenLots } from '../src/market/lot-replacement';
import { getNoReferrerPayoutAvailability } from '../src/market/no-referrer-payout';
import { requireBuyDraftPayees, requireConfirmedBuyTerms } from '../src/wallet/buy-confirmed-terms';

// C1 (Fable review 2026-11-25): a node shows a real lot "10 ZSAT at 1,500 sats/ZSAT" as "1,000 ZSAT at 15". Both cost
// 15,000 sats, so the wallet popup looks right, and before this fix the buyer received 10 ZSAT.
const listingTxid = 'aa'.repeat(32);
const key = `${listingTxid}:0`;
const shownLot = { listingId: listingTxid, lotIndex: 0, valueAtomic: '100000000000', unitPriceSats: 15,
  priceSats: '15000', status: 'open' as const, height: 5, txIndex: 1 };
const realLot = { ...shownLot, valueAtomic: '1000000000', unitPriceSats: 1_500 };
const noReferrerScript = () => {
  const payout = getNoReferrerPayoutAvailability();
  return payout.available ? payout.scriptHex : '';
};
const copy = Object.fromEntries(['seller', 'referrer', 'protocol', 'node', 'anchor', 'listing', 'buyerFee', 'price',
  'lotCount', 'lotLabel', 'lots', 'buyAmount'].map((name) => [name, name])) as MarketActionCopy;
const confirmed = createBuySummary({
  lots: [shownLot], noReferrerPayoutScriptHex: noReferrerScript(), hasReferrer: false, networkFeeSats: 500n,
  copy,
}) as TransactionSummary;
const provenView = (lot: { valueAtomic: string; unitPriceSats: number | string }) => ({ market: { listings: [{
  id: listingTxid,
  lots: [{ lotIndex: 0, status: 'open', valueAtomic: lot.valueAtomic, unitPriceSats: lot.unitPriceSats }],
}] } });
const selection = [{ listingTxid, lotIndex: 0 }];
const termsError = (run: () => void) => {
  try {
    run();
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return 'accepted';
};

describe('a BUY takes only the lots on the terms the buyer confirmed', () => {
  it('re-reading the market: a lot that now reads with another size or price counts as taken', () => {
    const confirmedLot = { key, valueAtomic: shownLot.valueAtomic, unitPriceSats: shownLot.unitPriceSats };
    const taken = expect.objectContaining({ code: 'BUY_LOT_TAKEN' });
    expect(() => replaceTakenLots([confirmedLot], [realLot])).toThrow(taken);
    // Same price, other size; same size, other price: neither is the confirmed lot.
    for (const changed of [{ ...shownLot, valueAtomic: '1000000000' }, { ...shownLot, unitPriceSats: 16 }]) {
      expect(() => replaceTakenLots([confirmedLot], [changed])).toThrow(taken);
    }
    // Only a lot with the confirmed terms stands in for it.
    const other = { ...shownLot, listingId: 'bb'.repeat(32), lotIndex: 3 };
    expect(replaceTakenLots([confirmedLot], [realLot, other], () => 0)).toEqual({
      keys: [`${'bb'.repeat(32)}:3`], replacedCount: 1,
    });
    expect(replaceTakenLots([confirmedLot], [shownLot])).toEqual({ keys: [key], replacedCount: 0 });
  });

  it('after the proof: the proven lot "10 ZSAT at 1,500" is refused for a confirmed "1,000 ZSAT at 15"', () => {
    expect(confirmed.marketGrossSats).toBe(15_000n);
    expect(termsError(() => requireConfirmedBuyTerms(confirmed, selection, provenView(realLot), '')))
      .toBe('BUY_TERMS_CHANGED');
    expect(termsError(() => requireConfirmedBuyTerms(confirmed, selection, provenView(shownLot), '')))
      .toBe('accepted');
    // The node's view carries the price as a string: read as the same number.
    expect(termsError(() => requireConfirmedBuyTerms(confirmed, selection,
      provenView({ ...shownLot, unitPriceSats: '15' }), ''))).toBe('accepted');
  });

  it('refuses a confirmation whose totals or payments the proven lots do not produce', () => {
    const cases: Array<Partial<TransactionSummary>> = [
      { marketAmountAtomic: 100000000001n },
      { marketGrossSats: 15_001n },
      { marketLotValuesAtomic: ['100000000001'] },
      { marketPriceSatsPerZsat: 16n },
      { outputs: confirmed.outputs.map((output, index) => (index === 0 ? { ...output, amount: output.amount + 1n }
        : output)) as TransactionSummary['outputs'] },
      { outputs: confirmed.outputs.slice(1) },
      { marketGrossSats: undefined },
    ];
    for (const change of cases) {
      expect(termsError(() => requireConfirmedBuyTerms({ ...confirmed, ...change }, selection,
        provenView(shownLot), ''))).toBe('BUY_TERMS_CHANGED');
    }
    // The fee split differs with a referrer: a BUY that would pay a referrer the buyer did not confirm is refused.
    expect(termsError(() => requireConfirmedBuyTerms(confirmed, selection, provenView(shownLot),
      '5120' + '22'.repeat(32)))).toBe('BUY_TERMS_CHANGED');
    const withReferrer = createBuySummary({ lots: [shownLot], noReferrerPayoutScriptHex: '', hasReferrer: true,
      referrerPayoutScriptHex: '5120' + '22'.repeat(32), networkFeeSats: 500n, copy }) as TransactionSummary;
    expect(termsError(() => requireConfirmedBuyTerms(withReferrer, selection, provenView(shownLot),
      '5120' + '22'.repeat(32)))).toBe('accepted');
    // The referrer the transaction path read is not the one the buyer confirmed paying.
    expect(termsError(() => requireConfirmedBuyTerms(withReferrer, selection, provenView(shownLot),
      '5120' + '33'.repeat(32)))).toBe('BUY_TERMS_CHANGED');
  });

  it('refuses a proven lot that is no longer for sale or carries no valid terms', () => {
    const view = { market: { listings: [{ id: listingTxid, lots: [{ lotIndex: 0, status: 'sold',
      valueAtomic: shownLot.valueAtomic, unitPriceSats: 15 }] }] } };
    expect(termsError(() => requireConfirmedBuyTerms(confirmed, selection, view, ''))).toBe('BUY_DATA_UNVERIFIED');
    for (const bad of [{ ...shownLot, valueAtomic: '0' }, { ...shownLot, unitPriceSats: 0 }, { ...shownLot,
      unitPriceSats: 1.5 }]) {
      expect(termsError(() => requireConfirmedBuyTerms(confirmed, selection, provenView(bad), '')))
        .toBe('BUY_TERMS_CHANGED');
    }
  });
});

// N6 (Fable re-review 2026-11-25): the draft about to be signed, not only the transaction path's reads.
describe('the BUY draft pays the referrer or the protocol what the confirmation showed', () => {
  const protocolRow = confirmed.outputs.find((output) => output.destinationKind === 'script');
  const draftRows = (sats: number, scriptHex: string) => [{ sats: 14_000, scriptHex: '5120' + '44'.repeat(32) },
    { sats, scriptHex }, { sats: 2_500, scriptHex: '5120' + '55'.repeat(32) }];

  it('accepts the draft that has the shown output, and refuses one paying another amount or script', () => {
    expect(protocolRow).toBeDefined();
    const { amount, destination } = protocolRow!;
    expect(termsError(() => requireBuyDraftPayees(confirmed, draftRows(Number(amount), destination)))).toBe('accepted');
    expect(termsError(() => requireBuyDraftPayees(confirmed, draftRows(Number(amount) - 1, destination))))
      .toBe('BUY_TERMS_CHANGED');
    expect(termsError(() => requireBuyDraftPayees(confirmed, draftRows(Number(amount), '5120' + '66'.repeat(32)))))
      .toBe('BUY_TERMS_CHANGED');
    expect(termsError(() => requireBuyDraftPayees(confirmed, undefined))).toBe('BUY_TERMS_CHANGED');
  });

  // Scan v2, item 8: the nodes' listing height put the lot in its age order; the proof shows the chain's own.
  it('refuses a proven lot listed at another height than the one that ordered it', () => {
    const proven = { market: { listings: [{ id: listingTxid, lots: [{ lotIndex: 0, status: 'open',
      valueAtomic: shownLot.valueAtomic, unitPriceSats: shownLot.unitPriceSats, listedHeight: 5 }] }] } };
    const orderedAt = (height: number | null) => new Map([[key, height]]);
    expect(termsError(() => requireConfirmedBuyTerms(confirmed, selection, proven, '', orderedAt(5)))).toBe('accepted');
    expect(termsError(() => requireConfirmedBuyTerms(confirmed, selection, proven, '', orderedAt(3))))
      .toBe('BUY_TERMS_CHANGED');
    // No agreed height (the nodes differed, so the ladder fell back to the listing txid order): nothing to compare.
    expect(termsError(() => requireConfirmedBuyTerms(confirmed, selection, proven, '', orderedAt(null))))
      .toBe('accepted');
  });
});

