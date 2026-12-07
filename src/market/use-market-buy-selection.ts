import { useEffect, useRef, useState } from 'preact/hooks';
import { MAX_BUY_LOTS } from 'zerosats-validator/consensus/params';
import type { MarketLot } from '../pages/MarketBuyPanel';
import type { Translator } from '../pages/page-types';
import type { BuyPresignStatuses } from './buy-presign-availability';
import { getBuyableLotsAtPrice } from './market-lots';
import { selectLotsForAmount, selectOldestLotsForMinimumBuy, type AmountSelection } from './order-selection';

export type AmountOption = 'under' | 'over';
// The lot search runs once typing pauses, not on every keystroke (Fable seventh review L-4): on a book of thousands of
// lots each search is real work. Leaving the field runs it at once; iOS does not leave it on a tap elsewhere, so every
// other action first settles a search still waiting (Fable eighth review L-1).
export const AMOUNT_SELECT_DELAY_MS = 250;
export type AmountChoice = { selection: AmountSelection; chosen: AmountOption | null };

export function useMarketBuySelection(input: {
  openLots: MarketLot[];
  buyableLots: MarketLot[];
  priceSatsPerZsat: number;
  localBuyTxid?: string | null;
  presignStatuses: BuyPresignStatuses;
  nodeMode: boolean;
  t: Translator;
}) {
  const [selectedLots, setSelectedLots] = useState<string[]>([]);
  const [desiredBuyAmount, setDesiredBuyAmount] = useState('');
  const [autoSelectNotice, setAutoSelectNotice] = useState('');
  const [amountChoice, setAmountChoice] = useState<AmountChoice | null>(null);
  const pending = useRef<{ price: number; mode: 'amount' | 'minimum' } | null>(null);
  const typed = useRef<{ timer: number; value: string } | null>(null);
  // A typed amount still waiting for its search: the selection shown belongs to an earlier amount.
  const [amountPending, setAmountPending] = useState(false);
  // The timer runs the search of the latest render, with the lots it has then.
  const applyTyped = useRef<(value: string) => void>(() => undefined);
  useEffect(() => () => {
    if (typed.current) window.clearTimeout(typed.current.timer);
  }, []);
  useEffect(() => {
    const valid = selectedLots.filter((key) => input.buyableLots.some(
      (lot) => `${lot.listingId}:${lot.lotIndex}` === key,
    ));
    if (valid.length === selectedLots.length) return;
    setSelectedLots(valid);
    // The suggested totals no longer hold once one of their lots is gone.
    setAmountChoice(null);
  }, [input.openLots, input.priceSatsPerZsat, input.localBuyTxid, input.presignStatuses]);
  useEffect(() => {
    if (pending.current?.price !== input.priceSatsPerZsat || input.buyableLots.length === 0) return;
    const mode = pending.current.mode;
    pending.current = null;
    if (mode === 'minimum') {
      setSelectedLots(selectOldestLotsForMinimumBuy(input.buyableLots));
      return;
    }
    const requestedZsat = Number(desiredBuyAmount);
    if (Number.isSafeInteger(requestedZsat) && requestedZsat > 0) {
      selectAmount(requestedZsat);
    }
  }, [input.priceSatsPerZsat, input.presignStatuses, desiredBuyAmount]);
  // Never more than asked by default. The closest total not above the request is selected;
  // when lots cannot make the request exactly, the panel also offers the closest total above it.
  const selectAmount = (requestedZsat: number) => {
    const selection = selectLotsForAmount(input.buyableLots, requestedZsat);
    const chosen = selection.under ? 'under' : null;
    setSelectedLots(selection.under?.keys ?? []);
    setAmountChoice({ selection, chosen });
    setAutoSelectNotice('');
  };
  const chooseAmountOption = (option: AmountOption) => {
    // The options shown are an earlier amount's: search for the typed one instead.
    if (selectTypedAmountNow()) return;
    const combination = amountChoice?.selection[option];
    if (!amountChoice || !combination) return;
    pending.current = null;
    setSelectedLots(combination.keys);
    setAmountChoice({ ...amountChoice, chosen: option });
  };
  const autoSelectOldestLots = () => {
    dropTypedSearch();
    const requestedZsat = Number(desiredBuyAmount);
    if (!Number.isSafeInteger(requestedZsat) || requestedZsat <= 0) {
      setAmountChoice(null);
      setAutoSelectNotice(input.t('market.ladder.enterBuyAmount'));
      return;
    }
    pending.current = input.nodeMode && input.buyableLots.length === 0
      ? { price: input.priceSatsPerZsat, mode: 'amount' } : null;
    selectAmount(requestedZsat);
  };
  applyTyped.current = (value: string) => {
    const requestedZsat = Number(value);
    if (!Number.isSafeInteger(requestedZsat) || requestedZsat <= 0) {
      setAmountChoice(null);
      return;
    }
    pending.current = input.nodeMode && input.buyableLots.length === 0
      ? { price: input.priceSatsPerZsat, mode: 'amount' } : null;
    selectAmount(requestedZsat);
  };
  const setDesiredBuyAmountAndSelect = (value: string) => {
    setDesiredBuyAmount(value);
    if (typed.current) window.clearTimeout(typed.current.timer);
    const timer = window.setTimeout(() => {
      typed.current = null;
      setAmountPending(false);
      applyTyped.current(value);
    }, AMOUNT_SELECT_DELAY_MS);
    typed.current = { timer, value };
    setAmountPending(true);
  };
  const dropTypedSearch = () => {
    if (typed.current) window.clearTimeout(typed.current.timer);
    typed.current = null;
    setAmountPending(false);
  };
  // Runs a search still waiting for typing to pause (the field lost focus, or another action needs the selection);
  // true when one was waiting, so a Buy or an option chosen for the earlier amount does not go ahead.
  const selectTypedAmountNow = (): boolean => {
    const waiting = typed.current;
    if (!waiting) return false;
    dropTypedSearch();
    applyTyped.current(waiting.value);
    return true;
  };
  const toggleSelectedLot = (key: string) => {
    if (!input.buyableLots.some((lot) => `${lot.listingId}:${lot.lotIndex}` === key)) return;
    // A lot ticked by hand wins over a search still waiting for the typed amount.
    dropTypedSearch();
    pending.current = null;
    // A lot picked by hand replaces the suggested combination.
    setAmountChoice(null);
    setSelectedLots((current) => current.includes(key)
      ? current.filter((selectedKey) => selectedKey !== key)
      : current.length >= MAX_BUY_LOTS ? current : [...current, key]);
  };
  const selectLotsAtPrice = (nextPriceSatsPerZsat: number) => {
    // A price picked on the ladder wins over a search still waiting for the typed amount (Fable ninth review L-b):
    // it would otherwise replace this price's selection a moment later.
    dropTypedSearch();
    if (input.nodeMode && nextPriceSatsPerZsat !== input.priceSatsPerZsat) {
      pending.current = { price: nextPriceSatsPerZsat, mode: 'minimum' };
      setAmountChoice(null);
      setSelectedLots([]);
      return;
    }
    pending.current = null;
    setAmountChoice(null);
    const priceLots = getBuyableLotsAtPrice(input.openLots, nextPriceSatsPerZsat,
      input.localBuyTxid, input.nodeMode ? input.presignStatuses : undefined);
    setSelectedLots(selectOldestLotsForMinimumBuy(priceLots));
  };
  return {
    selectedLots, setSelectedLots, desiredBuyAmount, autoSelectNotice, amountChoice, chooseAmountOption,
    toggleSelectedLot, autoSelectOldestLots, setDesiredBuyAmountAndSelect, selectTypedAmountNow, selectLotsAtPrice,
    amountPending,
  };
}
