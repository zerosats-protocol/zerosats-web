import { MAX_BUY_LOTS } from 'zerosats-validator/consensus/params';
import { formatAtomicZsat } from '../market/format-atomic-zsat';
import { formatLotSizeGroups } from '../market/lot-size-groups';
import { buyTransactionsNeeded } from '../market/order-selection';
import type { AmountChoice, AmountOption } from '../market/use-market-buy-selection';
import type { Translator } from './page-types';

// f2: lots are indivisible, so a request the lots cannot make exactly gets two choices, "a little less" (selected
// by default) and "a little more".
export function MarketBuyAmountChoice(props: {
  choice: AmountChoice | null;
  locale: string;
  t: Translator;
  onChoose: (option: AmountOption) => void;
}) {
  const { choice, locale, t } = props;
  if (choice === null) return null;
  const { selection } = choice;
  const zsat = (amountAtomic: bigint) => formatAtomicZsat(amountAtomic.toString(), undefined, locale);
  if (selection.exact && selection.under) {
    return <small class="market-amount-choice-note" role="status">
      {t('market.amountChoice.exact', { amount: zsat(selection.under.amountAtomic) })}
    </small>;
  }
  if (!selection.under && !selection.over) {
    return <small class="market-amount-choice-note" role="status">{t('market.amountChoice.none')}</small>;
  }
  const options = (['under', 'over'] as const).filter((option) => selection[option] !== null);
  return <div class="market-amount-choice" role="group"
    aria-label={t('market.amountChoice.notExact', { amount: zsat(selection.targetAtomic) })}>
    <p role="status">{t('market.amountChoice.notExact', { amount: zsat(selection.targetAtomic) })}</p>
    {options.map((option) => <button type="button" key={option} aria-pressed={choice.chosen === option}
      class={choice.chosen === option ? 'active' : ''} onClick={() => props.onChoose(option)}>
      {t(`market.amountChoice.${option}`, { amount: zsat(selection[option]!.amountAtomic) })}
    </button>)}
  </div>;
}

// Shown above the BUY button, before the confirmation dialog: what the selected lots actually add up to.
export function MarketBuySelectionTotal(props: {
  amountAtomic: bigint;
  buyerPaysSats: bigint;
  lotCount: number;
  locale: string;
  t: Translator;
}) {
  const { t, locale } = props;
  return <div class="market-buy-selection-total" role="status">
    <span>{t('market.selectionTotal.label')}</span>
    <strong class="mono">{formatAtomicZsat(props.amountAtomic.toString(), undefined, locale)} ZSAT</strong>
    <span class="mono">{t('market.selectionTotal.detail', {
      total: props.buyerPaysSats.toLocaleString(locale),
      count: props.lotCount,
    })}</span>
  </div>;
}

// f4: the open lots at the price counted by size, and a note when the amount asked for takes more than one BUY.
export function MarketBuyLotGroups(props: {
  lotValuesAtomic: readonly string[];
  lotsNeeded: number | null;
  locale: string;
  t: Translator;
}) {
  const { t, locale } = props;
  if (props.lotValuesAtomic.length === 0) return null;
  const lotsNeeded = props.lotsNeeded ?? 0;
  return <div class="market-lot-groups">
    <p id="market-lot-groups">
      <span>{t('market.lotGroups.available')}</span>{' '}
      <strong class="mono">{formatLotSizeGroups(props.lotValuesAtomic, locale, t)} ZSAT</strong>
    </p>
    {lotsNeeded > MAX_BUY_LOTS && <p id="market-buy-split" class="market-disabled-note" role="status">
      {t('market.lotGroups.splitBuys', {
        count: lotsNeeded, max: MAX_BUY_LOTS, transactions: buyTransactionsNeeded(lotsNeeded),
      })}
    </p>}
  </div>;
}
