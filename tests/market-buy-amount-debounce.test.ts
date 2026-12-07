import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';
import { hookRunner } from './helpers/hook-runner';

// Fable seventh review L-4: the desired amount ran the lot search on every keystroke. It now runs once typing pauses,
// or at once when the field loses focus.
const searches = vi.hoisted(() => ({ amounts: [] as number[] }));
vi.mock('preact/hooks', async () => (await import('./helpers/hook-runner')).hookRunner.hooks);
vi.mock('../src/market/order-selection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/market/order-selection')>();
  return {
    ...actual,
    selectLotsForAmount: (...args: Parameters<typeof actual.selectLotsForAmount>) => {
      searches.amounts.push(args[1]);
      return actual.selectLotsForAmount(...args);
    },
  };
});

const { AMOUNT_SELECT_DELAY_MS, useMarketBuySelection } = await import('../src/market/use-market-buy-selection');

const lots = [1_000n, 2_000n, 5_000n].map((zsat, index) => ({
  listingId: index.toString(16).padStart(64, '0'), lotIndex: 0, valueAtomic: String(zsat * ATOMIC_PER_ZSAT),
  priceSats: '100000', unitPriceSats: 10, status: 'open' as const, height: 10 + index, txIndex: null,
}));
const render = () => hookRunner.render(() => useMarketBuySelection({
  openLots: lots, buyableLots: lots, priceSatsPerZsat: 10, presignStatuses: {}, nodeMode: false,
  t: (key: string) => key,
}));
const type = (value: string) => {
  for (let end = 1; end <= value.length; end += 1) render().setDesiredBuyAmountAndSelect(value.slice(0, end));
};

describe('the desired buy amount', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    searches.amounts = [];
  });
  afterEach(() => {
    hookRunner.unmount();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('shows every keystroke at once and searches once, for the whole amount, when typing pauses', () => {
    type('3000');
    expect(render().desiredBuyAmount).toBe('3000');
    expect(searches.amounts).toEqual([]);
    vi.advanceTimersByTime(AMOUNT_SELECT_DELAY_MS - 1);
    expect(searches.amounts).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(searches.amounts).toEqual([3_000]);
    expect(render().selectedLots).toHaveLength(2);
  });

  it('searches at once when the field loses focus, and not again when the pause would have ended', () => {
    type('5000');
    render().selectTypedAmountNow();
    expect(searches.amounts).toEqual([5_000]);
    expect(render().amountChoice?.selection.exact).toBe(true);
    vi.advanceTimersByTime(AMOUNT_SELECT_DELAY_MS);
    expect(searches.amounts).toEqual([5_000]);
  });

  it('clears the suggestion for an amount that is not a whole positive number', () => {
    type('1000');
    vi.advanceTimersByTime(AMOUNT_SELECT_DELAY_MS);
    expect(render().amountChoice).not.toBeNull();
    render().setDesiredBuyAmountAndSelect('');
    vi.advanceTimersByTime(AMOUNT_SELECT_DELAY_MS);
    expect(render().amountChoice).toBeNull();
    expect(searches.amounts).toEqual([1_000]);
  });

  // Fable eighth review L-1: iOS does not take focus off the field on a tap, so nothing ran the waiting search.
  describe('with a search still waiting (no blur, as on iOS)', () => {
    it('makes Buy wait: the typed amount is searched first, and Buy goes ahead only on the next tap', () => {
      type('1000');
      vi.advanceTimersByTime(AMOUNT_SELECT_DELAY_MS);
      type('3000');
      expect(render().amountPending).toBe(true);
      // MarketPage's Buy: submit only when no search was waiting.
      expect(render().selectTypedAmountNow()).toBe(true);
      expect(searches.amounts).toEqual([1_000, 3_000]);
      expect(render().amountPending).toBe(false);
      expect(render().amountChoice?.selection.targetAtomic).toBe(3_000n * ATOMIC_PER_ZSAT);
      expect(render().selectTypedAmountNow()).toBe(false);
    });

    it('keeps a lot ticked by hand within the pause, and drops the waiting search', () => {
      type('3000');
      const fiveThousand = `${lots[2].listingId}:0`;
      render().toggleSelectedLot(fiveThousand);
      vi.advanceTimersByTime(AMOUNT_SELECT_DELAY_MS);
      expect(render().selectedLots).toEqual([fiveThousand]);
      expect(render().amountPending).toBe(false);
      expect(searches.amounts).toEqual([]);
    });

    // Fable ninth review L-b: the waiting search replaced the selection of a price picked on the ladder.
    it('drops the waiting search when a price is picked on the ladder', () => {
      type('3000');
      render().selectLotsAtPrice(10);
      const picked = render().selectedLots;
      expect(picked.length).toBeGreaterThan(0);
      expect(render().amountPending).toBe(false);
      vi.advanceTimersByTime(AMOUNT_SELECT_DELAY_MS);
      expect(searches.amounts).toEqual([]);
      expect(render().selectedLots).toEqual(picked);
    });

    it('searches for the typed amount instead of taking an option offered for the earlier one', () => {
      type('4000');
      vi.advanceTimersByTime(AMOUNT_SELECT_DELAY_MS);
      expect(render().amountChoice?.selection.over).not.toBeNull();
      type('8000');
      render().chooseAmountOption('over');
      expect(searches.amounts).toEqual([4_000, 8_000]);
      expect(render().amountChoice?.selection.targetAtomic).toBe(8_000n * ATOMIC_PER_ZSAT);
      expect(render().amountChoice?.chosen).toBe('under');
    });
  });
});
