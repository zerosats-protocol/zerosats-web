import { describe, expect, it, vi } from 'vitest';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';
import { NodeApiClient } from '../src/api/node-client';
import { validateResponse } from '../src/api/node-response-validation';
import { readBuyPresignAvailability } from '../src/market/buy-presign-availability';
import { getBuyableLotsAtPrice, getOpenLotAtomicByPrice } from '../src/market/market-lots';
import { selectLotsForAmount, selectOldestLotsForMinimumBuy } from '../src/market/order-selection';
import { getBuyPanelState, isMarketLotCheckboxDisabled, lotSignatureKeys } from '../src/pages/MarketBuyPanel';
import type { MarketLot } from '../src/pages/MarketBuyPanel';
import { MAX_LIST_LOTS } from 'zerosats-validator/consensus/params';

const listingId = 'ab'.repeat(32);
const lotAtomic = (10_000n * ATOMIC_PER_ZSAT).toString();
const lots: MarketLot[] = [0, 1].map((lotIndex) => ({
  listingId,
  lotIndex,
  valueAtomic: lotAtomic,
  priceSats: '150000',
  unitPriceSats: 15,
  status: 'open',
  height: 10,
  txIndex: 0,
}));
const firstKey = `${listingId}:0`;
const secondKey = `${listingId}:1`;

function clientWithPresigs(indexes: number[]) {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({
    revealTxid: listingId,
    presigs: indexes.map((lotIndex) => ({ lotIndex, psbt: 'cHNidA==' })),
  }), { status: 200 }));
  return { client: new NodeApiClient('https://node.example', { fetcher }), fetcher };
}

describe('market BUY presign readiness', () => {
  it('skips an unsigned older lot in checkboxes, oldest selection, and the available ladder amount', () => {
    const statuses = { [firstKey]: 'waiting', [secondKey]: 'ready' } as const;
    const buyable = getBuyableLotsAtPrice(lots, 15, null, statuses);
    expect(isMarketLotCheckboxDisabled(lots[0], true, [], null, statuses)).toBe(true);
    expect(isMarketLotCheckboxDisabled(lots[1], true, [], null, statuses)).toBe(false);
    expect(selectLotsForAmount(buyable, 10_000).under?.keys).toEqual([secondKey]);
    expect(selectOldestLotsForMinimumBuy(buyable)).toEqual([secondKey]);
    expect(getOpenLotAtomicByPrice(lots, false, null, statuses)).toEqual({ '15': lotAtomic });
    expect(getBuyPanelState(lots, [firstKey, secondKey], null, statuses).selectedLots.map((lot) => lot.lotIndex))
      .toEqual([1]);
  });

  it('disables BUY when all listed lots are waiting, including a stale selection', () => {
    const statuses = { [firstKey]: 'waiting', [secondKey]: 'waiting' } as const;
    const state = getBuyPanelState(lots, [firstKey], null, statuses);
    expect(state.selectedLots).toEqual([]);
    expect(state.selectedBuyTotalSats).toBe(0n);
    expect(state.allPresignsUnavailable).toBe(true);
    expect(state.buyDisabled).toBe(true);
    expect(getOpenLotAtomicByPrice(lots, false, null, statuses)).toEqual({});
  });

  it('counts lots at other prices in the ladder while their presignatures are unread', () => {
    const otherPrice = lots.map((lot) => ({
      ...lot, listingId: 'cd'.repeat(32), unitPriceSats: 16, priceSats: '160000',
    }));
    const statuses = { [firstKey]: 'ready', [secondKey]: 'waiting' } as const;
    expect(getOpenLotAtomicByPrice([...lots, ...otherPrice], false, null, statuses)).toEqual({
      '15': lotAtomic,
      '16': (2n * BigInt(lotAtomic)).toString(),
    });
    expect(getBuyableLotsAtPrice(otherPrice, 16, null, statuses)).toEqual([]);
  });

  it('keeps signed lots buyable at their exact amount and price', () => {
    const statuses = { [firstKey]: 'ready', [secondKey]: 'ready' } as const;
    expect(getBuyableLotsAtPrice(lots, 15, null, statuses).map((lot) => lot.lotIndex)).toEqual([0, 1]);
    expect(isMarketLotCheckboxDisabled(lots[0], true, [], null, statuses)).toBe(false);
    expect(getBuyPanelState(lots, [firstKey], null, statuses).selectedBuyTotalSats).toBe(150_000n);
    expect(getBuyPanelState(lots, [firstKey], null, statuses).buyDisabled).toBe(false);
  });

  it('reads once per listing per node and accepts the copy on either agreeing node', async () => {
    const first = clientWithPresigs([]);
    const second = clientWithPresigs([0]);
    expect(await readBuyPresignAvailability([first.client, second.client], lots))
      .toEqual({ [firstKey]: 'ready', [secondKey]: 'waiting' });
    expect(first.fetcher).toHaveBeenCalledTimes(1);
    expect(second.fetcher).toHaveBeenCalledTimes(1);
  });

  it('treats a failed listing read as unavailable and rejects it before signing', async () => {
    const failed = new NodeApiClient('https://node.example', {
      fetcher: vi.fn(async () => new Response(JSON.stringify({ error: { code: 'NODE_ERROR', message: 'failed' } }),
        { status: 400 })),
    });
    const statuses = await readBuyPresignAvailability([failed], lots);
    expect(statuses).toEqual({ [firstKey]: 'error', [secondKey]: 'error' });
    expect(getBuyPanelState(lots, [firstKey], null, statuses).buyDisabled).toBe(true);
  });

  it('bounds listing presignature count and PSBT length at the validator limits', () => {
    const path = `/listings/${listingId}/presigs`;
    const presigs = Array.from({ length: MAX_LIST_LOTS }, (_, lotIndex) => ({
      lotIndex, psbt: 'A'.repeat(4_000),
    }));
    expect(validateResponse(path, { revealTxid: listingId, presigs })).toEqual({ revealTxid: listingId, presigs });
    expect(() => validateResponse(path, { revealTxid: listingId,
      presigs: [...presigs, { lotIndex: MAX_LIST_LOTS, psbt: 'AAAA' }],
    })).toThrow(/listing.presigs/);
    expect(() => validateResponse(path, { revealTxid: listingId,
      presigs: [{ lotIndex: 0, psbt: 'A'.repeat(4_001) }],
    })).toThrow(/listing.presigs\[0\]/);
  });
});

// CTO, 2026-11-30: before the nodes answered, every lot read "Waiting for the seller's signatures".
describe('what a lot says before its seller signatures are known', () => {
  it.each([
    [undefined, 'market.checkingSellerSignatures'],
    ['waiting', 'market.waitingForSellerSignatures'],
    ['error', 'market.presignCheckFailed'],
  ] as const)('with status %s reads %s', (status, title) => {
    expect(lotSignatureKeys(status)[0]).toBe(title);
  });
});
