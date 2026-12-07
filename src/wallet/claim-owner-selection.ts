export type ClaimSpendKey = { ownerPk: string; spendSecret: string };

export function claimOwnerSpendKey(
  entryOwnerPk: string,
  identityKey: ClaimSpendKey,
  mintKeys: readonly ClaimSpendKey[],
): ClaimSpendKey {
  if (entryOwnerPk === identityKey.ownerPk) return identityKey;
  const mintKey = mintKeys.find((key) => key.ownerPk === entryOwnerPk);
  if (mintKey) return mintKey;
  throw Object.assign(new Error('no spend key matches the pending claim owner'), {
    code: 'CLAIM_OWNER_KEY_NOT_FOUND',
  });
}
