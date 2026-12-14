import { describe, expect, it } from 'vitest';
import { atomicZsat } from '../src/market/atomic-zsat';
import { ATOMIC_PER_ZSAT, ANCHOR_REFUND_SATS_PER_SHARE } from 'zerosats-validator/consensus';
import { areSelectedLotsBuyable, MockMarketStore } from '../src/api/mock-market';
import { MIN_BUY_TOTAL_SATS, MIN_LOT_PRICE_SATS } from 'zerosats-validator/consensus';
import { nextTick, prevTick } from 'zerosats-validator/price-ticks';
import { getMarketOpeningPrice } from '../src/market/opening-price';
import { mockSnapshots } from '../src/api/mock-snapshots';
import { createDemoExampleListings } from '../src/api/mock-market-examples';
import type { TransactionSummary } from '../src/api/types';

describe('mock market listing store', () => {
  it('rechecks each selected BUY batch as one all-or-nothing set', () => {
    const batch = [
      { listingId: 'listing-a', lotIndex: 0, valueAtomic: '1000000000', priceSats: '100000',
        unitPriceSats: 100, status: 'open' as const, height: 10, txIndex: 0 },
      { listingId: 'listing-b', lotIndex: 1, valueAtomic: '1000000000', priceSats: '100000',
        unitPriceSats: 100, status: 'filled' as const, height: 10, txIndex: 1 },
    ];
    expect(areSelectedLotsBuyable(['listing-a:0'], batch)).toBe(true);
    expect(areSelectedLotsBuyable(['listing-a:0', 'listing-b:1'], batch)).toBe(false);
    expect(areSelectedLotsBuyable(['listing-a:0', 'listing-missing:2'], batch)).toBe(false);
  });
  it('seeds six validator-tick example prices around the opening price with valid lots', () => {
    const store = new MockMarketStore();
    const openingPriceSatsPerZsat = getMarketOpeningPrice(mockSnapshots.market.mintedShares);
    if (openingPriceSatsPerZsat === null) throw new Error('Validator opening price is unavailable.');
    const exampleData = createDemoExampleListings(openingPriceSatsPerZsat, mockSnapshots.market.height);
    if (exampleData === null) throw new Error('Expected valid nearby validator price ticks.');
    store.addInitialData(exampleData);
    const exampleLots = store.getOpenLots();
    const prices = [...new Set(exampleLots.map((lot) => lot.unitPriceSats))];
    const firstLowerPrice = prevTick(openingPriceSatsPerZsat);
    if (firstLowerPrice === null) throw new Error('Expected a lower validator price tick.');
    const firstHigherPrice = nextTick(openingPriceSatsPerZsat);
    const secondLowerPrice = prevTick(firstLowerPrice);
    if (secondLowerPrice === null) throw new Error('Expected a second lower validator price tick.');
    const secondHigherPrice = nextTick(firstHigherPrice);
    const thirdLowerPrice = prevTick(secondLowerPrice);
    const thirdHigherPrice = nextTick(secondHigherPrice);
    const minGrossSats = MIN_LOT_PRICE_SATS > MIN_BUY_TOTAL_SATS
      ? MIN_LOT_PRICE_SATS
      : MIN_BUY_TOTAL_SATS;

    expect(prices).toEqual([firstLowerPrice, firstHigherPrice, secondLowerPrice,
      secondHigherPrice, thirdLowerPrice, thirdHigherPrice]);
    expect(exampleLots).toHaveLength(12);
    expect(exampleLots.every((lot) => BigInt(lot.priceSats) >= minGrossSats)).toBe(true);
    expect(exampleLots.every((lot) => lot.listingId.startsWith('demo-example-listing-'))).toBe(true);
    expect(store.getListings()).toEqual([]);
    store.setActiveWallet('wallet-2');
    store.confirm('buy', {
      kind: 'buy',
      outputs: [],
      networkFeeSats: 0n,
      burnSats: 0n,
      marketLotIds: [`${exampleLots[0].listingId}:${exampleLots[0].lotIndex}`],
    }, mockSnapshots.market.height);
    expect(store.getOpenLots()).toHaveLength(11);
    expect(store.getListings()).toEqual([]);
  });

  it('rejects listings above available ZSAT and allocates unique incremental IDs', () => {
    const store = new MockMarketStore();
    const summary = createListingSummary();

    expect(store.validate('list', summary, 999n)).toBe('MOCK_INSUFFICIENT_ZSAT_FOR_LISTING');
    expect(store.validate('list', summary, 1_000n)).toBeNull();
    store.confirm('list', summary, 1);
    store.confirm('list', summary, 2);

    expect(store.getListings().map((listing) => listing.id)).toEqual([
      'mock-listing-2',
      'mock-listing-1',
    ]);
    expect(store.getCancelableAmountAtomic([
      { listingTxid: 'mock-listing-1', lotIndex: 0 },
      { listingTxid: 'mock-listing-2', lotIndex: 0 },
    ]))
      .toBe(2_000n * ATOMIC_PER_ZSAT);
  });

  it('derives status trades, 24-hour volume, and burns from confirmed mock market activity', () => {
    const store = new MockMarketStore();
    const listingSummary = { ...createListingSummary(), burnAtomic: 321n };
    store.confirm('list', listingSummary, 10);
    store.confirm('buy', {
      kind: 'buy',
      outputs: [],
      networkFeeSats: 1n,
      burnSats: 0n,
      marketLotIds: ['mock-listing-1:0'],
    }, 11);

    expect(store.getStatusSummary(11)).toEqual({
      recentTrades: [{ priceSatsPerZsat: 120, lotCount: 1, height: 11 }],
      volume24hSats: 120_000n,
      cumulativeBurnAtomic: 321n,
    });
  });

  it('keeps each wallet listings private while buyers see and partially fill open lots', () => {
    const store = new MockMarketStore();
    const listingSummary = createListingSummary();
    listingSummary.marketParts = 2;
    listingSummary.marketLotsAtomic = [listingSummary.marketAmountAtomic! / 2n, listingSummary.marketAmountAtomic! / 2n];
    listingSummary.outputs[1].amount = 2n * ANCHOR_REFUND_SATS_PER_SHARE;
    store.confirm('list', listingSummary, 10);

    store.setActiveWallet('wallet-2');
    expect(store.getListings()).toEqual([]);
    expect(store.getOpenLots()).toHaveLength(2);
    const buySummary: TransactionSummary = {
      kind: 'buy',
      outputs: [],
      networkFeeSats: 1n,
      burnSats: 0n,
      marketLotIds: ['mock-listing-1:0'],
    };
    expect(store.validate('buy', buySummary, 0n)).toBeNull();
    store.confirm('buy', buySummary, 11);
    expect(store.getListings()).toEqual([]);

    store.setActiveWallet('wallet-1');
    expect(store.getListings()).toEqual([{
      id: 'mock-listing-1',
      priceSatsPerZsat: 120n,
      amountAtomic: 500n * ATOMIC_PER_ZSAT,
      lotCount: 1,
      status: 'open',
      lots: [
        { lotIndex: 1, valueAtomic: '50000000000', status: 'open' },
        { lotIndex: 0, valueAtomic: '50000000000', status: 'filled' },
      ],
    }]);
  });

  it('marks a partially filled listing cancelled after its remaining lots are withdrawn', () => {
    const store = new MockMarketStore();
    const listingSummary = createListingSummary();
    listingSummary.marketParts = 2;
    listingSummary.marketLotsAtomic = [listingSummary.marketAmountAtomic! / 2n, listingSummary.marketAmountAtomic! / 2n];
    listingSummary.outputs[1].amount = 2n * ANCHOR_REFUND_SATS_PER_SHARE;
    store.confirm('list', listingSummary, 10);
    store.confirm('buy', {
      kind: 'buy',
      outputs: [],
      networkFeeSats: 1n,
      burnSats: 0n,
      marketLotIds: ['mock-listing-1:0'],
    }, 11);
    store.confirm('cancel', createCancelSummary(['mock-listing-1']), 12);

    expect(store.getListings()[0]).toMatchObject({
      amountAtomic: 0n,
      lotCount: 0,
      status: 'cancelled',
    });
  });

  it('marks a listing filled when every lot has been bought', () => {
    const store = new MockMarketStore();
    store.confirm('list', createListingSummary(), 10);
    store.confirm('buy', {
      kind: 'buy',
      outputs: [],
      networkFeeSats: 1n,
      burnSats: 0n,
      marketLotIds: ['mock-listing-1:0'],
    }, 11);

    expect(store.getListings()[0]).toMatchObject({
      amountAtomic: 0n,
      lotCount: 0,
      status: 'filled',
    });
  });
});

function createListingSummary(): TransactionSummary {
  const amountAtomic = 1_000n * ATOMIC_PER_ZSAT;
  return {
    kind: 'list',
    outputs: [
      {
        destination: 'mock listing',
        destinationKind: 'label',
        amount: atomicZsat(amountAtomic),
        unit: 'ZSAT',
        purpose: 'mock listing',
      },
      {
        destination: 'anchor refund',
        destinationKind: 'label',
        amount: ANCHOR_REFUND_SATS_PER_SHARE,
        unit: 'sats',
        purpose: 'anchor refund',
      },
    ],
    networkFeeSats: 1n,
    burnSats: 0n,
    burnAtomic: 0n,
    marketPriceSatsPerZsat: 120n,
    marketAmountAtomic: amountAtomic,
    marketParts: 1,
    marketLotsAtomic: [amountAtomic],
  };
}

function createCancelSummary(listingIds: string[]): TransactionSummary {
  return {
    kind: 'cancel',
    outputs: [{
      destination: 'anchor refund',
      destinationKind: 'label',
      amount: ANCHOR_REFUND_SATS_PER_SHARE,
      unit: 'sats',
      purpose: 'anchor refund',
    }],
    networkFeeSats: 1n,
    burnSats: 0n,
    marketCancelLots: listingIds.map((listingTxid) => ({ listingTxid, lotIndex: 1 })),
  };
}
