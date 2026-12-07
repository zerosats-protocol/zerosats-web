import { getMarketPriceView } from 'zerosats-validator/consensus/browser';
import { PRICE_DOWN_WINDOW_BLOCKS } from 'zerosats-validator/consensus/params';

type Translator = (key: string, values?: Record<string, string | number>) => string;

export function getNextPriceEvaluationHeight(height: number): number {
  return getMarketPriceView({ ledger: {}, height }).nextEvaluationHeight;
}

export function getMarketBurnBpsAtPrice(currentPriceSatsPerZsat: number, priceSatsPerZsat: number): number {
  const marketPriceView = getMarketPriceView({
    ledger: { currentPrice: currentPriceSatsPerZsat },
    height: 0,
    prices: [priceSatsPerZsat],
  });
  return (marketPriceView.burnBpsAtPrice as Record<string, number>)[String(priceSatsPerZsat)];
}

export function formatBurnPercent(burnBps: number): string {
  return (burnBps / 100).toFixed(2).replace(/(\.\d*?)0+$/u, '$1').replace(/\.$/u, '');
}

export function getPriceDownAllowanceMessage(
  translate: Translator,
  priceDownTicksRemaining: number | undefined,
  nextPriceDownAllowedHeight: number | undefined,
): string | null {
  if (priceDownTicksRemaining !== undefined && priceDownTicksRemaining > 0) {
    return translate('market.ladder.priceDownRemaining', {
      blocks: PRICE_DOWN_WINDOW_BLOCKS,
      count: priceDownTicksRemaining,
    });
  }
  if (nextPriceDownAllowedHeight !== undefined) {
    return translate('market.ladder.priceDownRestores', { height: nextPriceDownAllowedHeight });
  }
  return null;
}
