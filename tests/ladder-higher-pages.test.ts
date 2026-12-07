import { describe, expect, it } from 'vitest';
import { LADDER_PAGE_ROWS, hasHigherLadderPage, visibleMarketLadder } from '../src/market/ladder';

// Founder feedback 11-09: a seller could not list far above the current price, because the ladder only ever showed the
// current price and the eight ticks above it. Listing has no upper price limit (docs 5.3), so the ladder pages upward.
describe('price ladder pages of higher prices', () => {
  it('shows nine ticks per page, each page starting one tick above the last', () => {
    expect(LADDER_PAGE_ROWS).toBe(9);
    expect(visibleMarketLadder(40, 'up', {}, 0)).toEqual([40, 42, 44, 46, 48, 50, 55, 60, 65]);
    expect(visibleMarketLadder(40, 'up', {}, 1)).toEqual([70, 75, 80, 85, 90, 95, 100, 110, 120]);
    expect(visibleMarketLadder(40, 'up', {}, 2)).toEqual([130, 140, 150, 160, 170, 180, 190, 200, 225]);
  });

  it('keeps lower listed prices on the first page only', () => {
    expect(visibleMarketLadder(14, 'up', { 12: '1000000000000' }, 0))
      .toEqual([12, 14, 15, 16, 17, 18, 19, 20, 22, 24]);
    expect(visibleMarketLadder(14, 'up', { 12: '1000000000000' }, 1))
      .toEqual([26, 28, 30, 32, 34, 36, 38, 40, 42]);
  });

  it('offers a higher page until the top of the tick grid, and the last page is short', () => {
    expect(hasHigherLadderPage(40, 0)).toBe(true);
    expect(hasHigherLadderPage(40, 50)).toBe(true);
    expect(hasHigherLadderPage(40, 51)).toBe(false);
    expect(visibleMarketLadder(40, 'up', {}, 51)).toEqual([8_000_000_000_000_000, 8_500_000_000_000_000,
      9_000_000_000_000_000]);
    expect(visibleMarketLadder(40, 'up', {}, 52)).toEqual([]);
  });

  it('leaves the downward view unchanged and refuses a fractional page', () => {
    expect(visibleMarketLadder(40, 'down', {}, 3)).toEqual([40, 38, 36, 34, 32, 30, 28, 26, 24]);
    expect(() => visibleMarketLadder(40, 'up', {}, 1.5)).toThrow('higher pages must be a whole number');
    expect(() => hasHigherLadderPage(40, 0.5)).toThrow('higher pages must be a whole number');
  });
});
