import {
  MAX_PRICE_DOWN_TICKS_PER_WINDOW,
  MIN_BUY_TOTAL_SATS,
  PRICE_DOWN_WINDOW_BLOCKS,
  PRICE_EVAL_INTERVAL_BLOCKS,
  PRICE_MIN_SALES_FOR_ADJUSTMENT,
  PRICE_NO_BUYER_TIMEOUT_BLOCKS,
} from 'zerosats-validator/consensus/params';
import type { Translator } from './page-types';

// Signet 12-08 (user report): a BUY at 20 sats/ZSAT left the reference price at 15, which read as an error. The reference
// price is the consensus current price, not the last trade: beside it, how and when it moves (docs 5.6), with the
// numbers read from the consensus parameters. The median is weighted by the sats each sale paid (amountSats in the
// validator's weightedSaleMedian), not by ZSAT (twenty-seventh review L1).
// The no-buyer count (resetHeight) restarts not only on a price change (twenty-seventh review M2): also at the market
// opening, on a LIST that puts the first open lots at the reference price, and on a BUY of the earliest open lot at it
// (validator market-state.mjs initializeMarketPrice, market-replay-listing.mjs, market-replay-spend.mjs).
export function MarketPriceRule({ t, locale }: { t: Translator; locale: string }) {
  const values = {
    interval: PRICE_EVAL_INTERVAL_BLOCKS.toLocaleString(locale),
    sales: PRICE_MIN_SALES_FOR_ADJUSTMENT.toLocaleString(locale),
    minSats: MIN_BUY_TOTAL_SATS.toLocaleString(locale),
    timeout: PRICE_NO_BUYER_TIMEOUT_BLOCKS.toLocaleString(locale),
    // Twenty-seventh review M3: the decline limit (docs 5.6).
    window: PRICE_DOWN_WINDOW_BLOCKS.toLocaleString(locale),
    maxTicks: MAX_PRICE_DOWN_TICKS_PER_WINDOW.toLocaleString(locale),
  };
  return <details class="market-price-rule">
    <summary>{t('market.priceRule.summary')}</summary>
    <p>{t('market.priceRule.notLastTrade', values)}</p>
    <p>{t('market.priceRule.up', values)}</p>
    <p>{t('market.priceRule.down', values)}</p>
    <p>{t('market.priceRule.limit', values)}</p>
  </details>;
}
