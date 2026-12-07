import { describe, expect, it } from 'vitest';
import { formatAtomicZsat } from '../src/market/format-atomic-zsat';
import { isTick, minimumLotMilliZsat, nextTick, prevTick, tickDistance } from '../src/market/quotes';
import { quoteCurrentPriceListingBurn } from 'zerosats-validator/consensus';
import { ATOMIC_PER_SHARE, ZSAT_PER_SHARE } from 'zerosats-validator/consensus/params';

describe('shared market ticks', () => {
  it('uses the same interval boundaries as the validator', () => {
    expect([19,49,99,199,499,999,1999].map(nextTick)).toEqual([20,50,100,200,500,1000,2000]);
    expect(nextTick(200)).toBe(225);
    expect(prevTick(200)).toBe(190);
    expect(tickDistance(190,225)).toBe(2);
    expect(isTick(201)).toBe(false);
  });

  it('quotes minimum lot size in milli-ZSAT with upward rounding', () => {
    expect(minimumLotMilliZsat(120)).toBe(833_334n);
    expect(minimumLotMilliZsat(200)).toBe(500_000n);
  });

  it('reads the burn schedule from the validator quote function', () => {
    const prices = [200,190,180,170,160,150,140,100];
    const burns = prices.map((unitPriceSats) => quoteCurrentPriceListingBurn({
      currentPrice: 200,
      lots: [{ unitPriceSats, valueAtomic: ATOMIC_PER_SHARE.toString() }],
    }).burnsAtomic[0]);
    // One 1/200 step of the share amount per 10-sat price drop, then the validator's cap (see MAX_LISTING_BURN_BPS).
    const step = ATOMIC_PER_SHARE / 200n;
    expect(burns).toEqual(['0', ...[1n, 2n, 3n, 4n, 5n, 6n].map((count) => (step * count * 10n).toString()),
      (ATOMIC_PER_SHARE / 2n).toString()]);
    expect(() => minimumLotMilliZsat(201)).toThrow(/tick/);
  });
});

describe('ZSAT atomic amount formatting', () => {
  it('formats atomic amounts using the validator 10^8 atomic units per ZSAT', () => {
    expect(formatAtomicZsat('83400000000')).toBe('834');
    expect(formatAtomicZsat(ATOMIC_PER_SHARE.toString())).toBe(ZSAT_PER_SHARE.toLocaleString('en'));
  });

  it('formats integer and fractional balances with the requested locale', () => {
    const fractionalAtomic = '123456789012345';
    const integerAtomic = '123456700000000';

    expect(formatAtomicZsat(fractionalAtomic, undefined, 'en')).toBe('1,234,567.89012345');
    expect(formatAtomicZsat(fractionalAtomic, undefined, 'vi')).toBe('1.234.567,89012345');
    expect(formatAtomicZsat(integerAtomic, undefined, 'en')).toBe('1,234,567');
    expect(formatAtomicZsat(integerAtomic, undefined, 'vi')).toBe('1.234.567');
  });
});
