// Pieces shared by the BUY verification stages: the error codes and the status-view row finders.
import { codedError } from './node-transaction-shared';

export type RecordValue = Record<string, unknown>;

export const BUY_DATA_UNVERIFIED = 'BUY_DATA_UNVERIFIED';
// A verified proof shows the lot is sold, cancelled or otherwise not buyable: the BUY stops at once.
export const BUY_LOT_UNAVAILABLE = 'BUY_LOT_UNAVAILABLE';
// Not a verdict on the data: the node is busy or still syncing, so the purchase was not started.
export const BUY_DATA_RETRY_LATER = 'BUY_DATA_RETRY_LATER';
const RETRY_LATER_CODES: ReadonlySet<string> = new Set([
  'NODE_SYNCING', 'STATE_PROOF_RATE_LIMITED', 'STATE_PROOF_UNAVAILABLE',
]);

export interface BuySelection {
  listingTxid: string;
  lotIndex: number;
}

export function unverified(reason: string): never {
  throw codedError(BUY_DATA_UNVERIFIED, `BUY data could not be verified: ${reason}`);
}

export function failedProof(code: string): never {
  if (RETRY_LATER_CODES.has(code)) throw codedError(BUY_DATA_RETRY_LATER, `state proof not available: ${code}`);
  return unverified(`state proof failed: ${code}`);
}

export function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function listingsOf(view: RecordValue): RecordValue[] {
  const market = view.market;
  const listings = isRecord(market) ? market.listings : undefined;
  if (!Array.isArray(listings)) return unverified('the status view has no listing records');
  return listings.filter(isRecord);
}

export function lowercaseHex(value: unknown): string {
  return typeof value === 'string' ? value.toLowerCase() : '';
}

export function findListing(view: RecordValue, listingTxid: string): RecordValue {
  const wanted = listingTxid.toLowerCase();
  const listing = listingsOf(view).find((row) => String(row.id ?? row.txid).toLowerCase() === wanted);
  return listing ?? unverified(`listing ${listingTxid} is not in the status view`);
}

// A lot a rule upgrade expired is still valid for consensus (A5), but the rules no longer offer it for sale and the
// validator's builders refuse it unless the caller opts in (A1, validator 4c4694322); this page never buys one.
export const BUY_LOT_UPGRADE_EXPIRED = 'BUY_LOT_UPGRADE_EXPIRED';

export function findBuyableLot(listing: RecordValue, lotIndex: number): RecordValue {
  const lots = Array.isArray(listing.lots) ? listing.lots.filter(isRecord) : [];
  const lot = lots.find((row) => row.lotIndex === lotIndex);
  if (lot?.status === 'upgrade_expired') {
    throw codedError(BUY_LOT_UPGRADE_EXPIRED, `lot ${lotIndex} of ${String(listing.id)} was expired by a rule upgrade`);
  }
  if (!lot || lot.status !== 'open') return unverified(`lot ${lotIndex} of ${String(listing.id)} is not open`);
  return lot;
}
