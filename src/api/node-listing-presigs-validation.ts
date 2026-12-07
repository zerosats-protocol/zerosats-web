import { MAX_LIST_LOTS } from 'zerosats-validator/consensus/params';
import { isSafeIntegerAtLeast, requireRecord, throwInvalid } from './node-validation-helpers';

// The longest presignature PSBT a node accepts. The validator exports it only from wallet-browser, which would pull the
// whole wallet entry into the entry bundle, so this is the frontend's one copy; tests/validator-constants.test.ts keeps
// it equal to the export. node-price-body.ts derives its response byte cap from it.
export const MAX_PRESIGN_PSBT_CHARS = 4_000;

export interface ListingPresigsView {
  revealTxid: string;
  presigs: Array<{ lotIndex: number; psbt: string }>;
}

export function validateListingPresigs(path: string, value: unknown) {
  const view = requireRecord(value, 'listing presignatures');
  const listingTxid = path.slice('/listings/'.length, -'/presigs'.length);
  if (view.revealTxid !== listingTxid || !Array.isArray(view.presigs)
    || view.presigs.length > MAX_LIST_LOTS) {
    throwInvalid('listing.presigs', 'must match the listing and contain at most the validator lot limit');
  }
  const seen = new Set<number>();
  const presigs = view.presigs.map((entry, index) => {
    const row = requireRecord(entry, `listing.presigs[${index}]`);
    if (!isSafeIntegerAtLeast(row.lotIndex) || row.lotIndex >= MAX_LIST_LOTS
      || seen.has(row.lotIndex) || typeof row.psbt !== 'string' || row.psbt.length > MAX_PRESIGN_PSBT_CHARS
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(row.psbt)) {
      throwInvalid(`listing.presigs[${index}]`, 'must have a unique lot index and bounded base64 PSBT');
    }
    seen.add(row.lotIndex);
    return { lotIndex: row.lotIndex, psbt: row.psbt };
  });
  return { revealTxid: listingTxid, presigs };
}
