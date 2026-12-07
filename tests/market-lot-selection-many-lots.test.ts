import { describe, expect, it } from 'vitest';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';
import { selectLotsForAmount } from '../src/market/order-selection';

const id = (index: number) => index.toString(16).padStart(64, '0');
const firstPick = () => 0;
const SIZES_ZSAT = [1_000n, 2_000n, 5_000n, 10_000n, 20_000n, 50_000n, 100_000n, 200_000n, 500_000n];
// 300 standard lots, every size spread through the age order.
const standardBook = Array.from({ length: 300 }, (_, index) => ({
  listingId: id(index), lotIndex: 0, height: null, txIndex: null,
  valueAtomic: String(SIZES_ZSAT[(index * 7) % 9] * ATOMIC_PER_ZSAT),
}));
// 300 odd lots of 1,000 to 1,999 ZSAT and a fraction, as LISTs before the standard sizes (f3) could make them.
const oddBook = Array.from({ length: 300 }, (_, index) => ({
  listingId: id(index), lotIndex: 0, height: null, txIndex: null,
  valueAtomic: String(BigInt(1_000 + (index * 397) % 1_000) * ATOMIC_PER_ZSAT + BigInt((index * 7_919) % 100_000_000)),
}));

describe('large requests over many lots (more than 4,096 totals)', () => {
  it('meets 4,567,000 and 6,789,000 ZSAT exactly within one BUY of at most 20 lots', () => {
    const smaller = selectLotsForAmount(standardBook, 4_567_000, { randomIndex: firstPick });
    expect(smaller).toMatchObject({ exact: true, over: null });
    expect(smaller.under?.amountAtomic).toBe(4_567_000n * ATOMIC_PER_ZSAT);
    expect(smaller.under?.keys).toHaveLength(16);
    const larger = selectLotsForAmount(standardBook, 6_789_000, { randomIndex: firstPick });
    expect(larger).toMatchObject({ exact: true, over: null });
    expect(larger.under?.amountAtomic).toBe(6_789_000n * ATOMIC_PER_ZSAT);
    expect(larger.under?.keys).toHaveLength(20);
  });

  it('offers odd lots within a ZSAT of 30,000 on both sides', () => {
    const selection = selectLotsForAmount(oddBook, 30_000, { randomIndex: firstPick });
    expect(selection.exact).toBe(false);
    expect(selection.under?.amountAtomic).toBe(2_999_917_952_373n);
    expect(selection.under?.keys).toHaveLength(20);
    expect(selection.over?.amountAtomic).toBe(3_000_007_919_000n);
    expect(selection.over?.keys).toHaveLength(18);
  });
});

describe('a size that only newer lots have', () => {
  it('finds the one 1,000 ZSAT lot behind 900 older 5,000 ZSAT lots', () => {
    const book = Array.from({ length: 1_000 }, (_, index) => ({
      listingId: id(index), lotIndex: 0, height: null, txIndex: null,
      valueAtomic: String((index === 900 ? 1_000n : 5_000n) * ATOMIC_PER_ZSAT),
    }));
    const selection = selectLotsForAmount(book, 1_000, { randomIndex: firstPick });
    expect(selection).toMatchObject({ exact: true, over: null, lotsNeeded: 1 });
    expect(selection.under?.keys).toEqual([`${id(900)}:0`]);
  });
});
