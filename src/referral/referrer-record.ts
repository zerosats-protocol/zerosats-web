// The status view's referrer table, keyed by referrer owner public key: a Map from the validator's status view, or a
// plain object once it has been carried through JSON. Every lookup of a referrer record goes through this module.
export type ReferrerTable = Map<string, unknown> | Record<string, unknown>;

export function isReferrerTable(referrers: unknown): referrers is ReferrerTable {
  return referrers instanceof Map || (referrers !== null && typeof referrers === 'object');
}

// The record for ownerPk, or undefined when the table is missing, has no such owner, or holds a non-object there.
// Plain objects are read through their own keys only, so a key such as "__proto__" never reaches the prototype.
export function findReferrerRecord(referrers: unknown, ownerPk: string): Record<string, unknown> | undefined {
  if (!isReferrerTable(referrers)) return undefined;
  let record: unknown;
  if (referrers instanceof Map) {
    record = referrers.get(ownerPk);
  } else if (Object.hasOwn(referrers, ownerPk)) {
    record = referrers[ownerPk];
  }
  return record !== null && typeof record === 'object' ? record as Record<string, unknown> : undefined;
}
