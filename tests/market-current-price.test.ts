import { describe, expect, it } from 'vitest';
import { priceAfterRefresh, selectCurrentMarketPrice } from '../src/market/use-market-page-data';
import { closestBuyablePrice, lowestBuyablePrice } from '../src/market/price-selection';
import { autoSelectedPrice } from '../src/market/use-selected-market-price';
import { buildMarketLadder, visibleMarketLadder } from '../src/market/ladder';
import { getBurnAmountAtomic } from '../src/market/transaction-summaries';
import { getMarketOpeningPrice } from '../src/market/opening-price';
import { mintParameters, mintStageView } from '../src/node/network-params';
import { MINT_STAGE_SHARES } from 'zerosats-validator/consensus/params';
import { showMarketLadderExampleNotice } from '../src/pages/MarketPriceLadder';

const nodePriceInput = { useRegtestMarket: false, hasReplay: false, replayPrice: null,
  isNodeDataSource: true, marketOpen: true, openingPrice: 15 };

describe('market current price', () => {
  it('keeps the last current price through a 14-to-14 refresh', () => {
    expect(priceAfterRefresh(14, 14)).toBe(14);
  });

  it('keeps the last current price while a refresh has no valid result', () => {
    expect(priceAfterRefresh(14, null)).toBe(14);
  });

  it('uses node 14 as the current ladder price', () => {
    const currentPrice = selectCurrentMarketPrice({ ...nodePriceInput, nodePrice: 14 });
    expect(currentPrice).toBe(14);
    expect(buildMarketLadder(currentPrice!, 'up', 2)).toEqual([14, 15]);
  });

  it('starts at the closest listed price and keeps the current price when it is listed', () => {
    expect(closestBuyablePrice(14, [12, 15, 20])).toBe(15);
    expect(closestBuyablePrice(14, [12, 14, 15])).toBe(14);
    expect(closestBuyablePrice(14, [])).toBe(14);
  });

  it('shows a lower listed price without expanding empty lower ticks', () => {
    expect(visibleMarketLadder(14, 'up', { 12: '1000000000000', 13: '0' }))
      .toEqual([12, 14, 15, 16, 17, 18, 19, 20, 22, 24]);
  });

  it.each([14.5, 0, '14', undefined])('rejects invalid node price %s', (nodePrice) => {
    expect(selectCurrentMarketPrice({ ...nodePriceInput, nodePrice })).toBeNull();
  });

  it('uses the validator listing burn quote at current price 14', () => {
    expect(getBurnAmountAtomic([1_000_000_000_000n], 12, 14)).toBe(142_800_000_000n);
    expect(getBurnAmountAtomic([2_000_000_000_000n], 13, 14)).toBe(142_800_000_000n);
    expect(getBurnAmountAtomic([2_000_000_000_000n], 15, 14)).toBe(0n);
  });

  it('uses the last mainnet share at the stage-size boundary', () => {
    const [stage1Price, stage2Price] = mintParameters('mainnet').stageUnitPricesSatsPerZsat;
    expect(mintStageView(MINT_STAGE_SHARES, 'mainnet').soldInCurrentStage).toBe(0);
    expect(getMarketOpeningPrice(MINT_STAGE_SHARES, 'mainnet')).toBe(stage1Price);
    expect(getMarketOpeningPrice(MINT_STAGE_SHARES + 1, 'mainnet')).toBe(stage2Price);
  });

  it('shows example data only in demo mode and retains the regtest no-live-index notice', () => {
    expect(showMarketLadderExampleNotice(false, false, true)).toBe(false);
    expect(showMarketLadderExampleNotice(false, false, false)).toBe(true);
    expect(showMarketLadderExampleNotice(false, true, true)).toBe(true);
  });

  it('opens the buy side at the lowest asking price, not the one nearest the reference price (f5)', () => {
    expect(lowestBuyablePrice([19, 12, 25])).toBe(12);
    expect(lowestBuyablePrice([])).toBeNull();
    expect(autoSelectedPrice(20, 20, [19, 12, 25], false)).toBe(12);
    expect(autoSelectedPrice(14, 14, [], false)).toBe(14);
  });

  it('keeps an automatically chosen price with lots when a lower listing appears, and a price the user chose', () => {
    expect(autoSelectedPrice(14, 14, [15], false)).toBe(15);
    expect(autoSelectedPrice(15, 14, [14, 15], false)).toBe(15);
    expect(autoSelectedPrice(16, 14, [14, 15], true)).toBe(16);
    expect(autoSelectedPrice(14, null, [15], false)).toBe(14);
  });

  it('selects the reference price while nothing can be bought, then the lowest asking price once lots appear', () => {
    // Signet after v2 (block 332,462): opening price 16, reference price 15, no buyable lot.
    expect(autoSelectedPrice(16, 15, [], false)).toBe(15);
    expect(autoSelectedPrice(15, 15, [22, 20], false)).toBe(20);
    // A price the user picked stays, with or without lots.
    expect(autoSelectedPrice(16, 15, [], true)).toBe(16);
    expect(autoSelectedPrice(16, 15, [20], true)).toBe(16);
  });
});
