import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';
import { MAX_BUY_LOTS, MIN_BUY_TOTAL_SATS } from 'zerosats-validator/consensus/params';
import { findNearestCombinations, type LotCombination } from './lot-combination-search';

export type SelectableLot = {
  listingId: string;
  lotIndex: number;
  valueAtomic: string;
  height: number | null;
  txIndex: number | null;
  anchorSpentInMempool?: boolean;
};

export type SelectedCombination = { keys: string[]; amountAtomic: bigint };

export type AmountSelection = {
  targetAtomic: bigint;
  // The default: the total closest to the request without going over it.
  under: SelectedCombination | null;
  // Offered next to `under` when no combination meets the request exactly: the total closest above it.
  over: SelectedCombination | null;
  exact: boolean;
  // How many lots, oldest first, it takes to reach the request; null when the lots at this price cannot.
  lotsNeeded: number | null;
};

// Same-price lots fill roughly first listed, first sold: the pick is random among the oldest
// lots, so two buyers asking at once rarely reach for the same lot. The window holds three times the lots the request
// needs, and never fewer than five.
export const OLDEST_WINDOW_LOT_MULTIPLE = 3;
export const OLDEST_WINDOW_MIN_LOTS = 5;
// When the oldest window cannot meet the request exactly, the search widens to this many oldest lots, at most one
// BUY's worth of each size: more lots of one size are never needed, and a size only newer lots have is still found.
export const WIDE_SEARCH_MAX_LOTS = 200;

export type RandomIndex = (size: number) => number;

export function lotKey(lot: Pick<SelectableLot, 'listingId' | 'lotIndex'>): string {
  return `${lot.listingId}:${lot.lotIndex}`;
}

export function selectLotsForAmount(
  lots: readonly SelectableLot[],
  desiredZsat: number,
  options: { maxLots?: number; randomIndex?: RandomIndex } = {},
): AmountSelection {
  if (!Number.isSafeInteger(desiredZsat) || desiredZsat < 1) {
    throw new RangeError('desired amount must be a positive whole ZSAT amount');
  }
  const maxLots = options.maxLots ?? MAX_BUY_LOTS;
  if (!Number.isInteger(maxLots) || maxLots < 1 || maxLots > MAX_BUY_LOTS) {
    throw new RangeError(`lot selection cap must be between 1 and ${MAX_BUY_LOTS}`);
  }
  const targetAtomic = BigInt(desiredZsat) * ATOMIC_PER_ZSAT;
  const orderedLots = buyableLotsByAge(lots);
  const lotsNeeded = countOldestLotsToReach(orderedLots, targetAtomic);
  const windowSize = oldestWindowSize(Math.min(lotsNeeded ?? orderedLots.length, maxLots));
  const windowLots = shuffleLots(orderedLots.slice(0, windowSize), options.randomIndex ?? secureRandomIndex);
  const inWindow = searchLots(windowLots, targetAtomic, maxLots);
  if (inWindow.exact || orderedLots.length <= windowSize) return { ...inWindow, targetAtomic, lotsNeeded };
  const wide = searchLots(wideSearchLots(orderedLots, maxLots), targetAtomic, maxLots);
  return {
    targetAtomic,
    under: closerCombination(inWindow.under, wide.under, (left, right) => left > right),
    over: wide.exact ? null : closerCombination(inWindow.over, wide.over, (left, right) => left < right),
    exact: wide.exact,
    lotsNeeded,
  };
}

// The lots a BUY of at least MIN_BUY_TOTAL_SATS needs, picked at random among the oldest at this price.
export function selectOldestLotsForMinimumBuy(
  lots: readonly (SelectableLot & { priceSats: string })[],
  randomIndex: RandomIndex = secureRandomIndex,
): string[] {
  const orderedLots = buyableLotsByAge(lots);
  let lotsNeeded = 0;
  let oldestGrossSats = 0n;
  while (lotsNeeded < orderedLots.length && lotsNeeded < MAX_BUY_LOTS && oldestGrossSats < MIN_BUY_TOTAL_SATS) {
    oldestGrossSats += BigInt(orderedLots[lotsNeeded].priceSats);
    lotsNeeded += 1;
  }
  const windowLots = shuffleLots(orderedLots.slice(0, oldestWindowSize(lotsNeeded)), randomIndex);
  const selectedKeys: string[] = [];
  let selectedGrossSats = 0n;
  for (const lot of windowLots) {
    if (selectedKeys.length >= MAX_BUY_LOTS || selectedGrossSats >= MIN_BUY_TOTAL_SATS) break;
    selectedKeys.push(lotKey(lot));
    selectedGrossSats += BigInt(lot.priceSats);
  }
  return selectedKeys;
}

// One BUY spends at most MAX_BUY_LOTS lots; a request that needs more is bought in this many transactions (f4).
export function buyTransactionsNeeded(lotCount: number, maxLots = MAX_BUY_LOTS): number {
  return Math.ceil(lotCount / maxLots);
}

export function oldestWindowSize(lotsNeeded: number): number {
  return Math.max(OLDEST_WINDOW_MIN_LOTS, OLDEST_WINDOW_LOT_MULTIPLE * lotsNeeded);
}

// A lot whose anchor is already spent by a BUY in the mempool is taken: selecting it would only fail.
export function buyableLotsByAge<T extends SelectableLot>(lots: readonly T[]): T[] {
  return lots.filter((lot) => lot.anchorSpentInMempool !== true).sort(compareLotsByAge);
}

function wideSearchLots(orderedLots: readonly SelectableLot[], maxLots: number): SelectableLot[] {
  const perSize = new Map<string, number>();
  const lots: SelectableLot[] = [];
  for (const lot of orderedLots) {
    if (lots.length >= WIDE_SEARCH_MAX_LOTS) break;
    const count = perSize.get(lot.valueAtomic) ?? 0;
    if (count >= maxLots) continue;
    perSize.set(lot.valueAtomic, count + 1);
    lots.push(lot);
  }
  return lots;
}

function countOldestLotsToReach(orderedLots: readonly SelectableLot[], targetAtomic: bigint): number | null {
  let reachedAtomic = 0n;
  for (let index = 0; index < orderedLots.length; index += 1) {
    reachedAtomic += BigInt(orderedLots[index].valueAtomic);
    if (reachedAtomic >= targetAtomic) return index + 1;
  }
  return null;
}

function searchLots(lots: readonly SelectableLot[], targetAtomic: bigint, maxLots: number) {
  const found = findNearestCombinations(lots.map((lot) => BigInt(lot.valueAtomic)), targetAtomic, maxLots);
  const toSelected = (combination: LotCombination | null): SelectedCombination | null => combination && {
    keys: combination.lotIndexes.map((index) => lotKey(lots[index])),
    amountAtomic: combination.amountAtomic,
  };
  return { under: toSelected(found.under), over: toSelected(found.over), exact: found.exact };
}

function closerCombination(
  first: SelectedCombination | null,
  second: SelectedCombination | null,
  isCloser: (left: bigint, right: bigint) => boolean,
): SelectedCombination | null {
  if (first === null) return second;
  if (second === null) return first;
  return isCloser(second.amountAtomic, first.amountAtomic) ? second : first;
}

export function shuffleLots<T>(lots: readonly T[], randomIndex: RandomIndex): T[] {
  const shuffled = [...lots];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = randomIndex(index + 1);
    if (!Number.isInteger(swapIndex) || swapIndex < 0 || swapIndex > index) {
      throw new RangeError('random index must be a whole number below the size');
    }
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

// Uniform in [0, size): values at the top of the 32-bit range, which would favour small indexes, are drawn again.
export function secureRandomIndex(size: number): number {
  const limit = Math.floor(0x1_0000_0000 / size) * size;
  const value = new Uint32Array(1);
  do {
    crypto.getRandomValues(value);
  } while (value[0] >= limit);
  return value[0] % size;
}

export function compareLotsByAge(left: SelectableLot, right: SelectableLot): number {
  const heightDifference = compareNullable(left.height, right.height);
  if (heightDifference !== 0) {
    return heightDifference;
  }

  const transactionDifference = compareNullable(left.txIndex, right.txIndex);
  if (transactionDifference !== 0) {
    return transactionDifference;
  }

  const listingDifference = left.listingId.localeCompare(right.listingId);
  return listingDifference || left.lotIndex - right.lotIndex;
}

function compareNullable(left: number | null, right: number | null): number {
  const leftValue = left ?? Number.MAX_SAFE_INTEGER;
  const rightValue = right ?? Number.MAX_SAFE_INTEGER;
  return leftValue - rightValue;
}
