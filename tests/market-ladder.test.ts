import { describe, expect, it } from 'vitest';
import { buildMarketLadder } from '../src/market/ladder';
import { selectLotsForAmount, selectOldestLotsForMinimumBuy } from '../src/market/order-selection';
import { getMarketOpeningPrice } from '../src/market/opening-price';
import {
  formatBurnPercent,
  getMarketBurnBpsAtPrice,
  getPriceDownAllowanceMessage,
} from '../src/market/price-view';
import english from '../src/i18n/en.json';
import simplifiedChinese from '../src/i18n/zh-CN.json';
import { mockSnapshots } from '../src/api/mock-snapshots';
import { ATOMIC_PER_SHARE } from 'zerosats-validator/consensus/params';

// Each shuffle step swaps a lot with itself, so the selection keeps the age order.
const keepAgeOrder = (size: number) => size - 1;

describe('validator tick price ladder', () => {
  it('uses the validator listing burn quote with exact ratios and a 50% cap', () => {
    expect(getMarketBurnBpsAtPrice(40, 38)).toBe(500);
    expect(getMarketBurnBpsAtPrice(40, 30)).toBe(2_500);
    expect(getMarketBurnBpsAtPrice(40, 19)).toBe(5_000);
    expect(getMarketBurnBpsAtPrice(120, 110)).toBe(833);
    expect(getMarketBurnBpsAtPrice(40, 40)).toBe(0);
    expect(getMarketBurnBpsAtPrice(40, 50)).toBe(0);
    expect(() => getMarketBurnBpsAtPrice(120, 119)).toThrow('price 119 is not a valid tick');
  });

  it('formats fractional burn percentages without dropping significant zeros', () => {
    expect(formatBurnPercent(83)).toBe('0.83');
    expect(formatBurnPercent(5000)).toBe('50');
  });

  it('renders localized burn and price decline allowance copy with concrete values', () => {
    expect(english.market.ladder.burnRule.replace('{percent}', formatBurnPercent(5000)))
      .toBe('Below the current price, the share burned equals the discount from the current price, up to 50%.');
    expect(simplifiedChinese.market.ladder.priceDownRemaining
      .replace('{blocks}', '144').replace('{count}', '2'))
      .toBe('任意 144 个区块内还可下降 2 档');
    expect(simplifiedChinese.market.ladder.priceDownRestores.replace('{height}', '465'))
      .toBe('下降额度已用完，第 #465 块起恢复。');
  });

  it('shows the allowance message from mock market data', () => {
    const message = getPriceDownAllowanceMessage((key, values = {}) => {
      const template = key === 'market.ladder.priceDownRemaining'
        ? english.market.ladder.priceDownRemaining
        : english.market.ladder.priceDownRestores;
      return Object.entries(values).reduce((result, [name, value]) => (
        result.replaceAll(`{${name}}`, String(value))
      ), template);
    }, mockSnapshots.market.priceDownTicksRemaining, mockSnapshots.market.nextPriceDownAllowedHeight);

    expect(message).toBe('Within any 144 blocks the price can still fall 2 more levels.');
  });

  it('passes validator price decline allowance fields to the public market snapshot', async () => {
    const { toPublicMarketSnapshot } = await import('../src/server/regtest-public');
    const snapshot = toPublicMarketSnapshot({
      marketPriceView: {
        height: 321,
        currentPrice: 120,
        priceDownTicksRemaining: 0,
        nextPriceDownAllowedHeight: 465,
      },
      state: { nodes: {}, listings: [] },
    });

    expect(snapshot).toMatchObject({
      priceDownTicksRemaining: 0,
      nextPriceDownAllowedHeight: 465,
    });
  });

  it('starts at the current price and follows the validator tick intervals upward', () => {
    expect(buildMarketLadder(120, 'up', 9)).toEqual([120, 130, 140, 150, 160, 170, 180, 190, 200]);
    expect(buildMarketLadder(120, 'up', 10).at(-1)).toBe(225);
  });

  it('paginates down across the validator interval boundary and stops at the floor', () => {
    expect(buildMarketLadder(120, 'down', 4)).toEqual([120, 110, 100, 95]);
    expect(buildMarketLadder(2, 'down', 8)).toEqual([2, 1]);
  });

  it('rejects a price that is not a validator tick', () => {
    expect(() => buildMarketLadder(125, 'up', 5)).toThrow('current price must be on a validator tick');
  });

  it('selects concrete lot keys by ZSAT amount using validator atomic units', () => {
    const lots = [
      { listingId: 'later', lotIndex: 0, valueAtomic: ATOMIC_PER_SHARE.toString(), height: 2, txIndex: 0 },
      { listingId: 'first', lotIndex: 0, valueAtomic: '83400000000', height: 1, txIndex: 0 },
    ];

    const selection = selectLotsForAmount(lots, 834, { randomIndex: keepAgeOrder });
    expect(selection.under).toEqual({ keys: ['first:0'], amountAtomic: 83_400_000_000n });
    expect(selection.exact).toBe(true);
  });

  it('selects the indivisible lots closest to the request without going over, and offers the next total above', () => {
    const lots = [
      { listingId: 'new', lotIndex: 0, valueAtomic: '80000000000', height: 12, txIndex: 0 },
      { listingId: 'old-b', lotIndex: 0, valueAtomic: '60000000000', height: 4, txIndex: 1 },
      { listingId: 'old-a', lotIndex: 1, valueAtomic: '60000000000', height: 4, txIndex: 0 },
    ];
    expect(selectLotsForAmount(lots, 1_100, { randomIndex: keepAgeOrder })).toEqual({
      targetAtomic: 110_000_000_000n,
      under: { keys: ['new:0'], amountAtomic: 80_000_000_000n },
      over: { keys: ['old-a:1', 'old-b:0'], amountAtomic: 120_000_000_000n },
      exact: false,
      lotsNeeded: 2,
    });
    expect(selectLotsForAmount(lots, 2_500, { randomIndex: keepAgeOrder })).toEqual({
      targetAtomic: 250_000_000_000n,
      under: { keys: ['old-a:1', 'old-b:0', 'new:0'], amountAtomic: 200_000_000_000n },
      over: null,
      exact: false,
      lotsNeeded: null,
    });
  });

  it('preselects the oldest lots until the validator minimum buy total is reached', () => {
    const lots = [
      { listingId: 'later', lotIndex: 0, valueAtomic: ATOMIC_PER_SHARE.toString(), priceSats: '12500', height: 2, txIndex: 0 },
      { listingId: 'first', lotIndex: 0, valueAtomic: ATOMIC_PER_SHARE.toString(), priceSats: '12499', height: 1, txIndex: 0 },
    ];

    expect(selectOldestLotsForMinimumBuy(lots, keepAgeOrder)).toEqual(['first:0', 'later:0']);
  });
});
