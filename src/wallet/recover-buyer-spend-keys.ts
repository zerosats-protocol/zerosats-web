import type { ScannedNote } from './scan-cursor';

export async function recoverBuyerSpendKeys(
  notes: readonly ScannedNote[],
  seedHex: string,
  deriveBuyerKey: (input: { seedHex: string; keyIndex: string }) => Promise<{
    buyerPk: string;
    buyerSpendSecret: string;
  }>,
): Promise<Array<{ ownerPk: string; spendSecret: string }>> {
  const keyIndexesByOwner = new Map<string, string>();
  for (const note of notes) {
    if (typeof note.ownerPk !== 'string' || typeof note.spendKeyIndex !== 'string'
      || !/^(0|[1-9][0-9]*)$/.test(note.spendKeyIndex)) continue;
    keyIndexesByOwner.set(note.ownerPk, note.spendKeyIndex);
  }
  const derivedKeys = await Promise.all([...keyIndexesByOwner].map(async ([ownerPk, keyIndex]) => {
    const key = await deriveBuyerKey({ seedHex, keyIndex });
    return String(key.buyerPk) === ownerPk
      ? { ownerPk, spendSecret: key.buyerSpendSecret }
      : null;
  }));
  return derivedKeys.filter((key): key is { ownerPk: string; spendSecret: string } => key !== null);
}
