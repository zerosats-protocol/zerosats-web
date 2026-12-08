import { describe, expect, it } from 'vitest';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';
import type { MarketLotsView } from '../src/api/node-client';
import { projectAgreeingMarketLots } from '../src/api/node-market-lots';
import { validateLots } from '../src/api/node-market-lots-validation';
import { getBuyableLotsAtPrice, getOpenLotAtomicByPrice } from '../src/market/market-lots';
import { selectLotsForAmount, selectOldestLotsForMinimumBuy } from '../src/market/order-selection';
import { getBuyPanelState, isMarketLotCheckboxDisabled } from '../src/pages/MarketBuyPanel';
import type { MarketLot } from '../src/pages/MarketBuyPanel';

const listingId = 'a'.repeat(64);
const spendingTxid = 'b'.repeat(64);
const lotAtomic = (10_000n * ATOMIC_PER_ZSAT).toString();
const lots: MarketLot[] = [0, 1].map((lotIndex) => ({
  listingId,
  lotIndex,
  valueAtomic: lotAtomic,
  priceSats: '1000000',
  unitPriceSats: 15,
  status: 'open',
  height: 10 + lotIndex,
  txIndex: 0,
}));

function nodeView(spent: boolean): MarketLotsView {
  return {
    height: 12,
    total: 2,
    offset: 0,
    lots: lots.map((lot) => ({
      listingTxid: lot.listingId,
      lotIndex: lot.lotIndex,
      valueAtomic: lot.valueAtomic,
      priceSats: lot.priceSats,
      unitPriceSats: lot.unitPriceSats,
      status: 'open',
      nodePayoutScriptHex: null,
      assignedStakeTxid: null,
      ...(spent && lot.lotIndex === 0
        ? { anchorSpentInMempool: true, anchorSpendingTxid: spendingTxid } : {}),
    })),
  };
}

describe('market lot mempool presentation', () => {
  it('disables a trading lot, skips it in oldest selection, and separates ladder amounts', () => {
    const offered = [{ ...lots[0], anchorSpentInMempool: true, anchorSpendingTxid: spendingTxid }, lots[1]];
    const buyable = getBuyableLotsAtPrice(offered, 15);
    expect(isMarketLotCheckboxDisabled(offered[0], true, [])).toBe(true);
    expect(isMarketLotCheckboxDisabled(offered[1], true, [])).toBe(false);
    expect(selectLotsForAmount(buyable, 10_000).under?.keys).toEqual([`${listingId}:1`]);
    expect(selectOldestLotsForMinimumBuy(buyable)).toEqual([`${listingId}:1`]);
    expect(getOpenLotAtomicByPrice(offered, false)).toEqual({ '15': lotAtomic });
    expect(getOpenLotAtomicByPrice(offered, true)).toEqual({ '15': lotAtomic });
  });

  it('disables buying when every lot is trading, including a stale selected key', () => {
    const offered = lots.map((lot) => ({ ...lot, anchorSpentInMempool: true }));
    const state = getBuyPanelState(offered, [`${listingId}:0`]);
    expect(state.selectedLots).toEqual([]);
    expect(state.selectedBuyTotalSats).toBe(0n);
    expect(state.allTrading).toBe(true);
    expect(state.buyDisabled).toBe(true);
    expect(getOpenLotAtomicByPrice(offered, false)).toEqual({});
    expect(getOpenLotAtomicByPrice(offered, true)).toEqual({
      '15': (20_000n * ATOMIC_PER_ZSAT).toString(),
    });
  });

  it('leaves lots with absent fields buyable and shows no trading amount', () => {
    expect(getBuyableLotsAtPrice(lots, 15).map((lot) => lot.lotIndex)).toEqual([0, 1]);
    expect(getOpenLotAtomicByPrice(lots, false)).toEqual({
      '15': (20_000n * ATOMIC_PER_ZSAT).toString(),
    });
    expect(getOpenLotAtomicByPrice(lots, true)).toEqual({});
    expect(getBuyPanelState(lots, [`${listingId}:0`]).buyDisabled).toBe(false);
  });

  it('marks a lot trading when either agreeing node reports true', () => {
    const merged = projectAgreeingMarketLots([nodeView(false), nodeView(true)]);
    expect(merged[0].anchorSpentInMempool).toBe(true);
    expect(merged[0].anchorSpendingTxid).toBe(spendingTxid);
    expect(merged[1].anchorSpentInMempool).toBeUndefined();
    expect(getBuyableLotsAtPrice(merged, 15).map((lot) => lot.lotIndex)).toEqual([1]);
  });

  it('takes lot states from the agreeing node furthest ahead', () => {
    const behind = nodeView(false);
    const ahead = { ...nodeView(false), height: 13, lots: nodeView(false).lots.slice(1) };
    expect(projectAgreeingMarketLots([behind, ahead]).map((lot) => lot.lotIndex)).toEqual([1]);
    expect(projectAgreeingMarketLots([ahead, behind]).map((lot) => lot.lotIndex)).toEqual([1]);
  });

  it('uses the locally known buy txid when it matches a spending txid', () => {
    const offered = [{ ...lots[0], anchorSpendingTxid: spendingTxid }, lots[1]];
    expect(isMarketLotCheckboxDisabled(offered[0], true, [], spendingTxid)).toBe(true);
    expect(getBuyableLotsAtPrice(offered, 15, spendingTxid).map((lot) => lot.lotIndex)).toEqual([1]);
  });
});

describe('optional node mempool fields', () => {
  it('accepts absent fields and a canonical true/txid pair', () => {
    expect((validateLots(nodeView(false)) as MarketLotsView).lots[0].anchorSpentInMempool)
      .toBeUndefined();
    expect((validateLots(nodeView(true)) as MarketLotsView).lots[0].anchorSpentInMempool)
      .toBe(true);
    const falseView = nodeView(true);
    falseView.lots[0].anchorSpentInMempool = false;
    expect((validateLots(falseView) as MarketLotsView).lots[0].anchorSpentInMempool)
      .toBe(false);
    const unspentView = nodeView(true);
    unspentView.lots[0].anchorSpentInMempool = false;
    unspentView.lots[0].anchorSpendingTxid = null as unknown as string;
    expect((validateLots(unspentView) as MarketLotsView).lots[0].anchorSpentInMempool)
      .toBe(false);
    // Validator 21d53ce6c sends an unspent anchor as false with no spending txid.
    const currentView = nodeView(false);
    currentView.lots[0].anchorSpentInMempool = false;
    expect((validateLots(currentView) as MarketLotsView).lots[0].anchorSpentInMempool)
      .toBe(false);
  });

  it('rejects a malformed or incomplete pair', () => {
    const invalid = nodeView(true) as MarketLotsView;
    invalid.lots[0].anchorSpentInMempool = 'true' as unknown as boolean;
    expect(() => validateLots(invalid)).toThrow(/anchorSpentInMempool/);
    invalid.lots[0].anchorSpentInMempool = true;
    invalid.lots[0].anchorSpendingTxid = undefined;
    expect(() => validateLots(invalid)).toThrow(/anchorSpentInMempool/);
    invalid.lots[0].anchorSpendingTxid = null as unknown as string;
    expect(() => validateLots(invalid)).toThrow(/anchorSpendingTxid/);
    invalid.lots[0].anchorSpendingTxid = 'B'.repeat(64);
    expect(() => validateLots(invalid)).toThrow(/anchorSpendingTxid/);
  });

  it('are checked by the lot checks loaded on first use, with the path in the error', async () => {
    const { validateLotsResponse } = await import('../src/api/node-client-validation');
    const { validateResponse } = await import('../src/api/node-response-validation');
    expect(() => validateResponse('/market/lots', nodeView(false))).toThrow(/validateLotsResponse/);
    await expect(validateLotsResponse('/market/lots?limit=500', nodeView(true))).resolves.toMatchObject({ height: 12 });
    const invalid = nodeView(true) as MarketLotsView;
    invalid.lots[0].anchorSpentInMempool = 'true' as unknown as boolean;
    await expect(validateLotsResponse('/market/lots?limit=500', invalid))
      .rejects.toThrow(/^\/market\/lots\?limit=500: .*anchorSpentInMempool/);
  });
});
