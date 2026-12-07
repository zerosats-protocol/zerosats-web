import { useEffect, useRef, useState } from 'preact/hooks';
import { isTick } from './quotes';
import { lowestBuyablePrice } from './price-selection';

export function autoSelectedPrice(
  selectedPrice: number,
  currentPrice: number | null,
  availablePrices: readonly number[],
  userSelected: boolean,
): number {
  if (currentPrice === null || !isTick(currentPrice) || userSelected) return selectedPrice;
  if (availablePrices.includes(selectedPrice)) return selectedPrice;
  // With no lot to buy, the reference price row (现价), not the opening price the page started from: on the empty
  // market after v2 activated, 16 stayed highlighted with "0 ZSAT" next to the 15 reference price.
  return lowestBuyablePrice(availablePrices) ?? currentPrice;
}

export function useSelectedMarketPrice(
  openingPrice: number,
  currentPrice: number | null,
  availablePrices: readonly number[],
) {
  const [selectedPrice, setSelectedPrice] = useState(openingPrice);
  const userSelected = useRef(false);

  // The page picks the lowest asking price only until one with lots is shown: a later, lower listing must not move
  // the selection under someone who is already choosing lots or typing an amount, and a price the user picked stays.
  useEffect(() => {
    const next = autoSelectedPrice(selectedPrice, currentPrice, availablePrices, userSelected.current);
    if (next !== selectedPrice) setSelectedPrice(next);
  }, [currentPrice, availablePrices.join(','), selectedPrice]);

  const selectPrice = (price: number) => {
    userSelected.current = true;
    setSelectedPrice(price);
  };
  return { selectedPrice, selectPrice };
}
