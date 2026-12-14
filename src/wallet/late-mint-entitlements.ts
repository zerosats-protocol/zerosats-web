import type { NoteScanBlock } from '../api/node-client';
import type { SpendKey } from './mint-spend-keys';

// The scanner looks for this wallet's MINTs from the scan's next key index up. Two MINTs sent one after the other can
// confirm in the other order: the later one moves the next index past the earlier one, whose ZSAT would then never
// show. The wallet already has the keys below that index, so such a MINT is seen here and the scanner is asked for it
// at its own index. A block without one costs one lookup per MINT and no second scan.
export async function withLateMints<T extends object>(
  found: readonly T[],
  blocks: readonly Pick<NoteScanBlock, 'mints'>[],
  // The wallet's MINT keys from index 0, in order.
  mintSpendKeys: readonly SpendKey[],
  nextMintKeyIndex: number,
  scanFrom: (keyIndex: number) => Promise<{ pendingEntitlements: readonly T[] }>,
): Promise<T[]> {
  const earlierIndexes = new Map(mintSpendKeys.slice(0, nextMintKeyIndex).map((key, index) => [key.ownerPk, index]));
  const lateIndexes = new Set<number>();
  for (const mint of blocks.flatMap((block) => block.mints ?? [])) {
    const index = earlierIndexes.get(String(mint.buyerPk));
    if (index !== undefined) lateIndexes.add(index);
  }
  const entitlements = [...found];
  for (const index of lateIndexes) {
    const { pendingEntitlements } = await scanFrom(index);
    entitlements.push(...pendingEntitlements.filter((entry) => 'mintKeyIndex' in entry
      && entry.mintKeyIndex === index));
  }
  return entitlements;
}
