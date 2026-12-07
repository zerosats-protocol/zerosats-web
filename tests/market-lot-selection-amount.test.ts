import { describe, expect, it } from 'vitest';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';
import { findNearestCombinations, MAX_COMBINATION_TOTALS } from '../src/market/lot-combination-search';
import { selectLotsForAmount } from '../src/market/order-selection';
import { MarketBuyAmountChoice, MarketBuySelectionTotal } from '../src/pages/MarketBuyAmountChoice';
import { translateMessage } from '../src/i18n';
import type { ComponentChildren, VNode } from 'preact';

const keepAgeOrder = (size: number) => size - 1;
const zsatAtomic = (amount: number) => BigInt(amount) * ATOMIC_PER_ZSAT;

function lots(sizesZsat: readonly number[]) {
  return sizesZsat.map((amount, index) => ({
    listingId: `l${index + 1}`, lotIndex: 0, valueAtomic: zsatAtomic(amount).toString(), height: index + 1, txIndex: 0,
  }));
}

function textContent(children: ComponentChildren): string {
  if (Array.isArray(children)) return children.map(textContent).join(' ');
  if (children === null || children === undefined || typeof children === 'boolean') return '';
  if (typeof children !== 'object') return String(children);
  return textContent((children as VNode).props.children);
}

describe('f2 nearest lot combinations', () => {
  it('finds the largest total not above the target and the smallest total above it', () => {
    expect(findNearestCombinations([3n, 5n, 7n], 11n, 20)).toEqual({
      under: { lotIndexes: [0, 2], amountAtomic: 10n },
      over: { lotIndexes: [1, 2], amountAtomic: 12n },
      exact: false,
    });
    expect(findNearestCombinations([3n, 5n, 7n], 11n, 1)).toEqual({
      under: { lotIndexes: [2], amountAtomic: 7n }, over: null, exact: false,
    });
    expect(findNearestCombinations([3n, 5n, 7n], 8n, 20)).toEqual({
      under: { lotIndexes: [0, 1], amountAtomic: 8n }, over: null, exact: true,
    });
    expect(findNearestCombinations([9n], 8n, 20)).toEqual({
      under: null, over: { lotIndexes: [0], amountAtomic: 9n }, exact: false,
    });
    expect(MAX_COMBINATION_TOTALS).toBe(4_096);
  });
});

describe('f2 buy amount selection', () => {
  it('selects an exact combination when the lots can make the amount', () => {
    expect(selectLotsForAmount(lots([5_000, 5_000, 2_000, 1_000]), 6_000, { randomIndex: keepAgeOrder })).toEqual({
      targetAtomic: zsatAtomic(6_000),
      under: { keys: ['l1:0', 'l4:0'], amountAtomic: zsatAtomic(6_000) },
      over: null,
      exact: true,
      lotsNeeded: 2,
    });
  });

  it('offers a little less and a little more when the lots cannot make the amount', () => {
    expect(selectLotsForAmount(lots([5_000, 5_000, 5_000]), 12_000, { randomIndex: keepAgeOrder })).toEqual({
      targetAtomic: zsatAtomic(12_000),
      under: { keys: ['l1:0', 'l2:0'], amountAtomic: zsatAtomic(10_000) },
      over: { keys: ['l1:0', 'l2:0', 'l3:0'], amountAtomic: zsatAtomic(15_000) },
      exact: false,
      lotsNeeded: 3,
    });
  });

  it('offers only a little more when every lot is larger than the amount', () => {
    const selection = selectLotsForAmount(lots([5_000, 5_000]), 3_000, { randomIndex: keepAgeOrder });
    expect(selection.under).toBeNull();
    expect(selection.over).toEqual({ keys: ['l1:0'], amountAtomic: zsatAtomic(5_000) });
  });

  it('reaches a total with the fewest lots', () => {
    const selection = selectLotsForAmount(lots([1_000, 1_000, 1_000, 1_000, 1_000, 5_000]), 5_000,
      { randomIndex: keepAgeOrder });
    expect(selection.under).toEqual({ keys: ['l6:0'], amountAtomic: zsatAtomic(5_000) });
    expect(selection.exact).toBe(true);
  });

  it('looks past the oldest window only when the window cannot make the amount exactly', () => {
    const selection = selectLotsForAmount(lots([5_000, 5_000, 5_000, 5_000, 5_000, 1_000]), 1_000,
      { randomIndex: keepAgeOrder });
    expect(selection).toEqual({
      targetAtomic: zsatAtomic(1_000),
      under: { keys: ['l6:0'], amountAtomic: zsatAtomic(1_000) },
      over: null,
      exact: true,
      lotsNeeded: 1,
    });
  });

  it('shows both choices with their totals, and what the selection adds up to', () => {
    const t = (key: string, values?: Record<string, string | number>) => translateMessage('en', key, values);
    const selection = selectLotsForAmount(lots([5_000, 5_000, 5_000]), 12_000, { randomIndex: keepAgeOrder });
    const choice = MarketBuyAmountChoice({ choice: { selection, chosen: 'under' }, locale: 'en', t, onChoose: () => {} });
    expect(textContent(choice)).toBe('Lots cannot make exactly 12,000 ZSAT. Choose one: '
      + 'A little less: 10,000 ZSAT A little more: 15,000 ZSAT');
    const total = MarketBuySelectionTotal({ amountAtomic: zsatAtomic(10_000), buyerPaysSats: 151_000n, lotCount: 2,
      locale: 'en', t });
    expect(textContent(total)).toBe('You buy 10,000  ZSAT 151,000 sats + network fee · 2 lots');
  });
});
