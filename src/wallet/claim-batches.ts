import { MAX_CLAIM_OWNERS, MAX_CLAIM_RECORDS } from 'zerosats-validator/consensus/params';

// One CLAIM proves ownership for at most this many owners (wallet-api limit; the validator does not export it yet).
// Each MINT is its own owner key, so a wallet with more MINTs claims them over several CLAIMs.
export { MAX_CLAIM_OWNERS };

export function claimOwnerId(entry: Record<string, unknown>): string {
  const owner = entry.mintKeyIndex !== undefined
    ? entry.buyerPk ?? entry.ownerPk
    : entry.ownerPk ?? entry.buyerPk;
  return String(owner);
}

// Splits records into CLAIM batches of at most MAX_CLAIM_RECORDS records and, when ownerOf names each record's owner,
// at most MAX_CLAIM_OWNERS distinct owners; the order of the records is kept.
export function splitClaimRecords<T>(records: readonly T[], ownerOf?: (record: T) => string | undefined): T[][] {
  const batches: T[][] = [];
  let batch: T[] = [];
  let owners = new Set<string>();
  for (const record of records) {
    const owner = ownerOf?.(record);
    const newOwner = owner !== undefined && !owners.has(owner);
    if (batch.length === MAX_CLAIM_RECORDS || (newOwner && owners.size === MAX_CLAIM_OWNERS)) {
      batches.push(batch);
      batch = [];
      owners = new Set();
    }
    batch.push(record);
    if (owner !== undefined) owners.add(owner);
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

export function selectClaimBatches<T extends { id: string; ownerId?: string }>(
  records: readonly T[], selectedIds: readonly string[],
): T[][] {
  const selected = new Set(selectedIds);
  return splitClaimRecords(records.filter((record) => selected.has(record.id)), (record) => record.ownerId);
}

export function reconcileClaimSelection(
  previousIds: readonly string[], pendingIds: readonly string[], selectedIds: readonly string[],
): string[] {
  const previous = new Set(previousIds);
  const selected = new Set(selectedIds);
  return pendingIds.filter((id) => !previous.has(id) || selected.has(id));
}
