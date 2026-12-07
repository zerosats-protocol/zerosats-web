import { loadDeriveMintOneTimeKeyFromSeed } from './settlement-browser-loader';

export type SpendKey = { ownerPk: string; spendSecret: string };

export async function deriveMintSpendKeys(seedHex: string, nextMintKeyIndex: number): Promise<SpendKey[]> {
  if (!Number.isSafeInteger(nextMintKeyIndex) || nextMintKeyIndex < 0) {
    throw new Error('invalid next mint key index');
  }
  const deriveMintKey = await loadDeriveMintOneTimeKeyFromSeed();
  const keys: SpendKey[] = [];
  for (let keyIndex = 0; keyIndex < nextMintKeyIndex; keyIndex += 1) {
    const key = await deriveMintKey({ seedHex, keyIndex });
    keys.push({ ownerPk: key.buyerPk, spendSecret: key.buyerSpendSecret });
  }
  return keys;
}

export function deduplicateSpendKeys(keys: readonly SpendKey[]): SpendKey[] {
  return [...new Map(keys.map((key) => [key.ownerPk, key])).values()];
}
