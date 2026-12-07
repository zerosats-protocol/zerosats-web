import { describe, expect, it } from 'vitest';
import { getBuyableLotsAtPrice, splitAmountAtomicIntoLots } from '../src/market/market-lots';
import type { MarketLot } from '../src/pages/MarketBuyPanel';

describe('market lot amount splitting', () => {
  it('places the remainder into lot zero', () => {
    expect(splitAmountAtomicIntoLots(10n, 3)).toEqual([4n, 3n, 3n]);
  });

  it('rejects an invalid lot count', () => {
    expect(() => splitAmountAtomicIntoLots(10n, 0)).toThrow(RangeError);
  });
});

describe('market buy lot selection', () => {
  it('shows both open node lots at the selected price and excludes another price or status', () => {
    const lots: MarketLot[] = [0, 1].map((lotIndex) => ({
      listingId: 'bf6557d7693701bb2c6d351d91126deda27bdcd1d6212e069c8e32b2b7d5fed7',
      lotIndex,
      valueAtomic: '1000000000000',
      priceSats: '100000',
      unitPriceSats: 10,
      status: 'open',
      height: null,
      txIndex: null,
    }));
    lots.push({ ...lots[0], lotIndex: 2, unitPriceSats: 11 });
    lots.push({ ...lots[1], lotIndex: 3, status: 'upgrade_expired' });

    expect(getBuyableLotsAtPrice(lots, 10).map((lot) => lot.lotIndex)).toEqual([0, 1]);
  });
});
