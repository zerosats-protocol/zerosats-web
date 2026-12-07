import type { Translator } from '../pages/page-types';
import { formatAtomicZsat } from './format-atomic-zsat';

export type LotSizeGroup = { valueAtomic: bigint; count: number };

// Lots of one size counted together, smallest size first.
export function groupLotSizes(valuesAtomic: readonly (bigint | string)[]): LotSizeGroup[] {
  const counts = new Map<bigint, number>();
  for (const value of valuesAtomic) {
    const valueAtomic = BigInt(value);
    counts.set(valueAtomic, (counts.get(valueAtomic) ?? 0) + 1);
  }
  return [...counts].map(([valueAtomic, count]) => ({ valueAtomic, count }))
    .sort((left, right) => (left.valueAtomic < right.valueAtomic ? -1 : left.valueAtomic > right.valueAtomic ? 1 : 0));
}

// "10 × 5,000, 3 × 10,000" (ZSAT per lot), joined the way the locale lists things.
export function formatLotSizeGroups(valuesAtomic: readonly (bigint | string)[], locale: string, t: Translator): string {
  return groupLotSizes(valuesAtomic)
    .map((group) => `${group.count.toLocaleString(locale)} × `
      + formatAtomicZsat(group.valueAtomic.toString(), undefined, locale))
    .join(t('market.lotGroups.joiner'));
}
