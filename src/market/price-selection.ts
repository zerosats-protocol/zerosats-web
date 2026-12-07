import { isTick } from './quotes';

export function closestBuyablePrice(currentPrice: number, availablePrices: readonly number[]): number {
  return [...availablePrices]
    .filter(isTick)
    .sort((left, right) => Math.abs(left - currentPrice) - Math.abs(right - currentPrice) || left - right)[0]
    ?? currentPrice;
}

// The buy side opens at the lowest asking price, not at the listed price nearest the
// reference price. Null when nothing on a tick is listed.
export function lowestBuyablePrice(availablePrices: readonly number[]): number | null {
  const prices = availablePrices.filter(isTick);
  return prices.length === 0 ? null : Math.min(...prices);
}
