// The listings a scan keeps: only this wallet's own. The validator's scanner also seeds its listing cache from any
// REFUND record's sourceData, without checking whose listing it was (market-settlement-browser.mjs, ee703c35f), so
// another wallet's refunded listing showed up in this wallet's history and My listings (twentieth review, item 3).
// A listing is this wallet's when the scanner recognized its LIST with one of the wallet's view keys (viewKeyIndex),
// or when its seller refund key is the wallet's identity, one of its refund identities or the owner of one of its
// notes.
export function ownListings<T extends Record<string, unknown>>(
  listings: readonly T[], ownerPks: Iterable<string>, notes: ReadonlyArray<Record<string, unknown>>,
): T[] {
  const owners = new Set(ownerPks);
  for (const note of notes) if (note.ownerPk !== undefined) owners.add(String(note.ownerPk));
  return listings.filter((listing) => listing.viewKeyIndex !== undefined
    || (listing.sellerRefundPk !== undefined && owners.has(String(listing.sellerRefundPk))));
}
