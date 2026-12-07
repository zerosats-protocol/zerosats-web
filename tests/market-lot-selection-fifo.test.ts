import { describe, expect, it } from 'vitest';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';
import {
  oldestWindowSize,
  secureRandomIndex,
  selectLotsForAmount,
  selectOldestLotsForMinimumBuy,
} from '../src/market/order-selection';
import { replaceTakenLots, type FreshMarketLot } from '../src/market/lot-replacement';

const zsat = (amount: number) => (BigInt(amount) * ATOMIC_PER_ZSAT).toString();
const keepAgeOrder = (size: number) => size - 1;
const alwaysFirst = () => 0;

function lotsOf(count: number, amountZsat: number, extra: Partial<FreshMarketLot> = {}) {
  return Array.from({ length: count }, (_, index) => ({
    listingId: `listing-${String(index + 1).padStart(2, '0')}`,
    lotIndex: 0,
    valueAtomic: zsat(amountZsat),
    priceSats: '150000',
    unitPriceSats: 15,
    status: 'open' as const,
    height: index + 1,
    txIndex: 0,
    ...extra,
  }));
}

describe('f1 same-price lot selection', () => {
  it('sizes the oldest window at three times the lots needed, never below five', () => {
    expect(oldestWindowSize(0)).toBe(5);
    expect(oldestWindowSize(1)).toBe(5);
    expect(oldestWindowSize(2)).toBe(6);
    expect(oldestWindowSize(3)).toBe(9);
    expect(oldestWindowSize(20)).toBe(60);
  });

  it('skips a lot whose anchor is already spent in the mempool', () => {
    const lots = lotsOf(3, 10_000);
    lots[0] = { ...lots[0], anchorSpentInMempool: true };
    expect(selectLotsForAmount(lots, 10_000, { randomIndex: keepAgeOrder }).under?.keys).toEqual(['listing-02:0']);
    expect(selectOldestLotsForMinimumBuy(lots, keepAgeOrder)).toEqual(['listing-02:0']);
  });

  it('picks among the five oldest lots for a one-lot request', () => {
    const lots = lotsOf(8, 10_000);
    expect(selectLotsForAmount(lots, 10_000, { randomIndex: keepAgeOrder }).under?.keys).toEqual(['listing-01:0']);
    // Fisher-Yates with every draw 0 moves the second-oldest lot to the front of the window of five.
    expect(selectLotsForAmount(lots, 10_000, { randomIndex: alwaysFirst }).under?.keys).toEqual(['listing-02:0']);
    const picked = new Set(Array.from({ length: 300 }, () => selectLotsForAmount(lots, 10_000).under?.keys[0] ?? 'none'));
    expect([...picked].every((key) => ['listing-01:0', 'listing-02:0', 'listing-03:0', 'listing-04:0',
      'listing-05:0'].includes(key))).toBe(true);
  });

  it('draws three lots from the nine oldest for a three-lot request', () => {
    const lots = lotsOf(12, 10_000);
    const selection = selectLotsForAmount(lots, 30_000, { randomIndex: alwaysFirst });
    expect(selection.under).toEqual({
      keys: ['listing-02:0', 'listing-03:0', 'listing-04:0'], amountAtomic: 3_000_000_000_000n,
    });
    expect(selection.exact).toBe(true);
    for (let round = 0; round < 100; round += 1) {
      const keys = selectLotsForAmount(lots, 30_000).under?.keys ?? [];
      expect(keys).toHaveLength(3);
      expect(keys.every((key) => Number(key.slice(8, 10)) <= 9)).toBe(true);
    }
  });

  it('draws uniform whole indexes below the size', () => {
    const draws = Array.from({ length: 200 }, () => secureRandomIndex(3));
    expect(draws.every((draw) => draw === 0 || draw === 1 || draw === 2)).toBe(true);
    expect(secureRandomIndex(1)).toBe(0);
  });
});

describe('f1 lot recheck before broadcast', () => {
  const confirmed = (lot: { listingId: string; lotIndex: number }) => ({
    key: `${lot.listingId}:${lot.lotIndex}`, valueAtomic: zsat(10_000), unitPriceSats: 15,
  });

  it('keeps lots that are still open and swaps a taken one for an open lot of the same size and price', () => {
    const fresh: FreshMarketLot[] = [
      ...lotsOf(2, 10_000),
      { ...lotsOf(1, 10_000)[0], listingId: 'spent', height: 3, anchorSpentInMempool: true },
      { ...lotsOf(1, 5_000)[0], listingId: 'smaller', height: 4 },
      { ...lotsOf(1, 10_000)[0], listingId: 'other-price', height: 5, unitPriceSats: 16 },
      { ...lotsOf(1, 10_000)[0], listingId: 'same', height: 6 },
    ];
    fresh[0] = { ...fresh[0], status: 'filled' };
    const result = replaceTakenLots([confirmed(fresh[0]), confirmed(fresh[1])], fresh, keepAgeOrder);
    expect(result).toEqual({ keys: ['same:0', 'listing-02:0'], replacedCount: 1 });
  });

  it('swaps a lot missing from the book and never picks a lot twice', () => {
    const fresh = lotsOf(3, 10_000);
    const gone = { listingId: 'gone', lotIndex: 0 };
    const result = replaceTakenLots([confirmed(gone), confirmed(fresh[0])], fresh, keepAgeOrder);
    expect(result).toEqual({ keys: ['listing-02:0', 'listing-01:0'], replacedCount: 1 });
  });

  it('refuses the BUY when no open lot of the same size and price is left', () => {
    const fresh = lotsOf(1, 10_000, { status: 'filled' });
    expect(() => replaceTakenLots([confirmed(fresh[0])], fresh, keepAgeOrder))
      .toThrow(expect.objectContaining({ code: 'BUY_LOT_TAKEN' }));
  });
});
