import type { ApiMarketLot } from '../api/types';
import {
  buyableLotsByAge, lotKey, oldestWindowSize, secureRandomIndex, shuffleLots, type RandomIndex,
} from './order-selection';

export type ConfirmedBuyLot = { key: string; valueAtomic: string; unitPriceSats: number };
export type FreshMarketLot = Pick<ApiMarketLot, 'listingId' | 'lotIndex' | 'valueAtomic' | 'unitPriceSats' | 'status'
  | 'height' | 'txIndex' | 'anchorSpentInMempool'>;

// Just before a BUY is built, the confirmed lots are read again. A lot another buyer took in
// the meantime (filled, gone from the book, or its anchor spent in the mempool) is swapped for another open lot with
// the same price and the same ZSAT, picked like the first selection. Amount and total price stay what the buyer
// confirmed; when no such lot is left the BUY is not built (AGENTS.md §3: never a smaller BUY than confirmed).
export function replaceTakenLots(
  confirmedLots: readonly ConfirmedBuyLot[],
  freshLots: readonly FreshMarketLot[],
  randomIndex: RandomIndex = secureRandomIndex,
): { keys: string[]; replacedCount: number } {
  const openLots = buyableLotsByAge(freshLots.filter((lot) => lot.status === 'open'));
  const openByKey = new Map(openLots.map((lot) => [lotKey(lot), lot]));
  // C1 (Fable review 2026-11-25): a lot whose size or price now reads differently from what the buyer confirmed is
  // not the lot they confirmed; it counts as taken, and only a lot with the confirmed terms may stand in for it.
  const stillAsConfirmed = (confirmed: ConfirmedBuyLot) => {
    const fresh = openByKey.get(confirmed.key);
    return fresh !== undefined && sameTerms(fresh, confirmed);
  };
  const usedKeys = new Set(confirmedLots.filter(stillAsConfirmed).map((lot) => lot.key));
  let replacedCount = 0;
  const keys = confirmedLots.map((confirmed) => {
    if (stillAsConfirmed(confirmed)) return confirmed.key;
    const candidates = openLots.filter((lot) => sameTerms(lot, confirmed) && !usedKeys.has(lotKey(lot)));
    const replacement = shuffleLots(candidates.slice(0, oldestWindowSize(1)), randomIndex)[0];
    if (replacement === undefined) {
      throw Object.assign(new Error('a selected lot was taken and no open lot of the same size and price is left'), {
        code: 'BUY_LOT_TAKEN',
      });
    }
    usedKeys.add(lotKey(replacement));
    replacedCount += 1;
    return lotKey(replacement);
  });
  return { keys, replacedCount };
}

function sameTerms(lot: Pick<FreshMarketLot, 'valueAtomic' | 'unitPriceSats'>, confirmed: ConfirmedBuyLot): boolean {
  return lot.unitPriceSats === confirmed.unitPriceSats && lot.valueAtomic === confirmed.valueAtomic;
}
