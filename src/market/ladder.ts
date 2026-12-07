import { isTick, nextTick, prevTick } from './quotes';

export function buildMarketLadder(currentPrice: number, direction: 'up' | 'down', rows = 9): number[] {
  if (!isTick(currentPrice)) throw new RangeError('current price must be on a validator tick');
  if (!Number.isInteger(rows) || rows < 1 || rows > 100) throw new RangeError('ladder rows must be between 1 and 100');
  const prices = [currentPrice];
  while (prices.length < rows) {
    const previous = prices.at(-1)!;
    const next = direction === 'up' ? tickAbove(previous) : prevTick(previous);
    if (next === null) break;
    prices.push(next);
  }
  return prices;
}

// Price levels on one page of the ladder.
export const LADDER_PAGE_ROWS = 9;

// The first price of the page `higherPages` pages above the current price, or null past the highest tick. Listing has
// no upper price limit (docs 5.3: any tick), so the ladder pages upward as far as the tick grid goes.
function higherPageStart(currentPrice: number, higherPages: number): number | null {
  if (!Number.isInteger(higherPages) || higherPages < 0) throw new RangeError('higher pages must be a whole number');
  let start: number | null = currentPrice;
  for (let step = 0; step < higherPages * LADDER_PAGE_ROWS && start !== null; step += 1) start = tickAbove(start);
  return start;
}

// The validator's nextTick throws past the largest safe-integer price instead of returning null: that is the top.
function tickAbove(price: number): number | null {
  try {
    return nextTick(price);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

// Whether a page of higher prices follows the page `higherPages` pages above the current price.
export function hasHigherLadderPage(currentPrice: number, higherPages: number): boolean {
  return higherPageStart(currentPrice, higherPages + 1) !== null;
}

export function visibleMarketLadder(
  currentPrice: number,
  direction: 'up' | 'down',
  listedLotsByPrice: Readonly<Record<string, string>>,
  higherPages = 0,
): number[] {
  if (direction === 'down') return buildMarketLadder(currentPrice, direction, LADDER_PAGE_ROWS);
  const start = higherPageStart(currentPrice, higherPages);
  if (start === null) return [];
  const regularRows = buildMarketLadder(start, direction, LADDER_PAGE_ROWS);
  if (higherPages > 0) return regularRows;
  const lowerAvailablePrices = Object.entries(listedLotsByPrice)
    .filter(([price, amount]) => Number(price) < currentPrice && BigInt(amount) > 0n)
    .map(([price]) => Number(price))
    .filter(isTick)
    .sort((left, right) => left - right);
  return [...new Set([...lowerAvailablePrices, ...regularRows])];
}
