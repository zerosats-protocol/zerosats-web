// Finds the lot combinations nearest a target amount: the largest total not above it and the smallest total above it.
// Lots are indivisible, so this is a bounded subset sum over at most `maxLots` lots (MAX_BUY_LOTS per BUY).

export type LotCombination = {
  // Indexes into the lots passed in, in the order they were added.
  lotIndexes: number[];
  amountAtomic: bigint;
};

export type NearestCombinations = {
  under: LotCombination | null;
  over: LotCombination | null;
  exact: boolean;
};

// A cap on the distinct totals kept while searching, so a book of many different lot sizes stays a bounded amount of
// work per keystroke. It bites on large requests (thousands of totals in steps of the smallest lot) and on odd-sized
// lots; past twice the cap the largest totals are kept, so the result may then be a little off the best possible.
export const MAX_COMBINATION_TOTALS = 4_096;

type PartialCombination = { lotIndexes: number[] };

export function findNearestCombinations(
  lotValuesAtomic: readonly bigint[],
  targetAtomic: bigint,
  maxLots: number,
): NearestCombinations {
  // Every total not above the target, with the fewest lots that reach it (fewer lots, smaller BUY).
  const totals = new Map<bigint, PartialCombination>([[0n, { lotIndexes: [] }]]);
  let over: LotCombination | null = null;
  for (let lotIndex = 0; lotIndex < lotValuesAtomic.length; lotIndex += 1) {
    const valueAtomic = lotValuesAtomic[lotIndex];
    // Each lot is used at most once: extend only the totals reached before this lot.
    for (const [amountAtomic, partial] of [...totals]) {
      if (partial.lotIndexes.length >= maxLots) continue;
      const nextAmountAtomic = amountAtomic + valueAtomic;
      const nextIndexes = [...partial.lotIndexes, lotIndex];
      if (nextAmountAtomic > targetAtomic) {
        if (over === null || isCloserOver(nextAmountAtomic, nextIndexes, over)) {
          over = { lotIndexes: nextIndexes, amountAtomic: nextAmountAtomic };
        }
        continue;
      }
      const existing = totals.get(nextAmountAtomic);
      if (!existing || nextIndexes.length < existing.lotIndexes.length) {
        totals.set(nextAmountAtomic, { lotIndexes: nextIndexes });
      }
    }
    if (totals.size > 2 * MAX_COMBINATION_TOTALS) keepLargestTotals(totals);
  }
  const underAmountAtomic = [...totals.keys()].reduce((best, amount) => (amount > best ? amount : best), 0n);
  const exact = underAmountAtomic === targetAtomic;
  return {
    under: underAmountAtomic === 0n ? null
      : { lotIndexes: totals.get(underAmountAtomic)!.lotIndexes, amountAtomic: underAmountAtomic },
    over: exact ? null : over,
    exact,
  };
}

// Past the cap the largest totals stay, and the empty one, so later lots still extend the combinations nearest the
// target. Refusing every new total instead kept only the first few lots' sums, and a request that 20 lots reach
// got no "more" option at all.
function keepLargestTotals(totals: Map<bigint, PartialCombination>): void {
  const kept = [...totals.keys()].sort((left, right) => (left > right ? -1 : left < right ? 1 : 0))
    .slice(0, MAX_COMBINATION_TOTALS - 1);
  const keep = new Set<bigint>([0n, ...kept]);
  for (const amountAtomic of totals.keys()) if (!keep.has(amountAtomic)) totals.delete(amountAtomic);
}

function isCloserOver(amountAtomic: bigint, lotIndexes: readonly number[], current: LotCombination): boolean {
  return amountAtomic < current.amountAtomic
    || amountAtomic === current.amountAtomic && lotIndexes.length < current.lotIndexes.length;
}
