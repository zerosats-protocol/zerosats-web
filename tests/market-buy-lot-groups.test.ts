import { describe, expect, it } from 'vitest';
import type { ComponentChildren, VNode } from 'preact';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';
import { groupLotSizes } from '../src/market/lot-size-groups';
import { buyTransactionsNeeded, selectLotsForAmount } from '../src/market/order-selection';
import { MarketBuyLotGroups } from '../src/pages/MarketBuyAmountChoice';
import { loadLocale, translateMessage } from '../src/i18n';

const zsat = (amount: number) => (BigInt(amount) * ATOMIC_PER_ZSAT).toString();

function textContent(children: ComponentChildren): string {
  if (Array.isArray(children)) return children.map(textContent).join('');
  if (children === null || children === undefined || typeof children === 'boolean') return '';
  if (typeof children !== 'object') return String(children);
  return textContent((children as VNode).props.children);
}

describe('f4 buy panel lot groups', () => {
  it('counts lots of one size together, smallest size first', async () => {
    await loadLocale('zh-CN');
    const values = [zsat(10_000), zsat(5_000), ...Array.from({ length: 9 }, () => zsat(5_000)), zsat(10_000),
      zsat(10_000)];
    expect(groupLotSizes(values)).toEqual([
      { valueAtomic: BigInt(zsat(5_000)), count: 10 },
      { valueAtomic: BigInt(zsat(10_000)), count: 3 },
    ]);
    const english = (key: string, values?: Record<string, string | number>) => translateMessage('en', key, values);
    const chinese = (key: string, values?: Record<string, string | number>) => translateMessage('zh-CN', key, values);
    const view = (t: typeof english, locale: string) => textContent(MarketBuyLotGroups({
      lotValuesAtomic: values, lotsNeeded: 2, locale, t,
    }));
    expect(view(english, 'en')).toBe('Open lots at this price: 10 × 5,000, 3 × 10,000 ZSAT');
    expect(view(chinese, 'zh-CN')).toBe('这个价位可买的包： 10 × 5,000，3 × 10,000 ZSAT');
  });

  it('asks for more than one BUY only above the 20-lot cap', () => {
    expect(buyTransactionsNeeded(20)).toBe(1);
    expect(buyTransactionsNeeded(21)).toBe(2);
    expect(buyTransactionsNeeded(45)).toBe(3);
    const t = (key: string, values?: Record<string, string | number>) => translateMessage('en', key, values);
    const lots = Array.from({ length: 30 }, (_, index) => ({
      listingId: `l${index}`, lotIndex: 0, valueAtomic: zsat(10_000), height: index, txIndex: 0,
    }));
    const selection = selectLotsForAmount(lots, 250_000);
    expect(selection.lotsNeeded).toBe(25);
    expect(selection.under?.keys).toHaveLength(20);
    expect(selection.under?.amountAtomic).toBe(BigInt(zsat(200_000)));
    const text = textContent(MarketBuyLotGroups({
      lotValuesAtomic: lots.map((lot) => lot.valueAtomic), lotsNeeded: selection.lotsNeeded, locale: 'en', t,
    }));
    expect(text).toBe('Open lots at this price: 30 × 10,000 ZSAT'
      + 'This amount takes 25 lots, but one purchase holds at most 20. Buy it in 2 transactions; '
      + 'the lots below are the first one.');
    const atCap = textContent(MarketBuyLotGroups({
      lotValuesAtomic: lots.map((lot) => lot.valueAtomic), lotsNeeded: 20, locale: 'en', t,
    }));
    expect(atCap).toBe('Open lots at this price: 30 × 10,000 ZSAT');
  });
});
