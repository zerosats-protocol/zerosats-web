import { codedError } from './node-transaction-shared';
import { MAX_LIST_LOTS } from 'zerosats-validator/consensus/params';
import type { ApiMarketLot } from '../api/types';
import { isLotTrading } from '../market/market-lots';
import { listingMinimumForRuleVersion } from '../market/list-lot-limits';

export type SelectedMarketLot = { listingTxid: string; lotIndex: number };

export function requireVerifiedBuyLots(
  selectedLotIds: readonly string[],
  verifiedLotsByListing: ReadonlyMap<string, ReadonlySet<number>>,
): SelectedMarketLot[] {
  const unavailable = () => codedError(
    'ANCHOR_PRESIGNS_UNAVAILABLE',
    'every selected lot must have a valid id and a verified seller presignature; refresh the quote',
  );
  if (selectedLotIds.length === 0) throw unavailable();
  if (new Set(selectedLotIds).size !== selectedLotIds.length) {
    throw codedError('BUY_LOT_DUPLICATE', 'the same market lot cannot be selected more than once');
  }
  // AGENTS.md §3: reject the entire intent, never silently reduce the confirmed selection.
  return selectedLotIds.map((id) => {
    const match = /^([0-9a-f]{64}):(0|[1-9][0-9]*)$/.exec(id);
    if (!match) throw unavailable();
    const listingTxid = match[1];
    const lotIndex = Number(match[2]);
    if (!Number.isSafeInteger(lotIndex) || !verifiedLotsByListing.get(listingTxid)?.has(lotIndex)) {
      throw unavailable();
    }
    return { listingTxid, lotIndex };
  });
}

export function selectOwnedCancelListings<T extends Record<string, unknown>>(
  selectedListingIds: readonly string[],
  ownedListings: readonly T[],
): T[] {
  const ownedById = new Map(ownedListings.map((listing) => [String(listing.listingTxid ?? '').toLowerCase(), listing]));
  const selected = selectedListingIds.map((listingId) => ownedById.get(listingId.toLowerCase()));
  if (selected.length === 0 || selected.some((listing) => listing === undefined)) {
    throw codedError('CANCEL_NOT_OWNED', 'CANCEL can only spend this wallet’s own open listings');
  }
  return selected as T[];
}

export function requireOpenCancelLots(
  selectedLots: readonly SelectedMarketLot[],
  marketListings: readonly Record<string, unknown>[],
  marketLots: readonly ApiMarketLot[],
): SelectedMarketLot[] {
  if (selectedLots.length === 0 || selectedLots.length > MAX_LIST_LOTS * marketListings.length) {
    throw codedError('CANCEL_LOT_NOT_OPEN', 'CANCEL selection has no valid lots');
  }
  const keys = selectedLots.map((lot) => `${lot.listingTxid}:${lot.lotIndex}`);
  if (new Set(keys).size !== keys.length) {
    throw codedError('CANCEL_LOT_NOT_OPEN', 'CANCEL selected the same lot more than once');
  }
  const perListing = new Map<string, number>();
  for (const selected of selectedLots) {
    const count = (perListing.get(selected.listingTxid) ?? 0) + 1;
    if (count > MAX_LIST_LOTS) {
      throw codedError('CANCEL_LOT_NOT_OPEN', 'CANCEL selected too many lots from one listing');
    }
    perListing.set(selected.listingTxid, count);
  }
  return selectedLots.map((selected) => {
    if (!/^[0-9a-f]{64}$/.test(selected.listingTxid)
      || !Number.isSafeInteger(selected.lotIndex)
      || selected.lotIndex < 0 || selected.lotIndex >= MAX_LIST_LOTS) {
      throw codedError('CANCEL_LOT_NOT_OPEN', 'CANCEL lot id is invalid');
    }
    const listing = marketListings.find((entry) => String(entry.id ?? entry.txid).toLowerCase()
      === selected.listingTxid);
    const lots = listing?.lots;
    const lot = Array.isArray(lots)
      ? lots.find((entry) => entry?.lotIndex === selected.lotIndex) as Record<string, unknown> | undefined
      : undefined;
    if (lot?.status !== 'open' && lot?.status !== 'upgrade_expired') {
      throw codedError('CANCEL_LOT_NOT_OPEN', 'selected CANCEL lot is no longer open');
    }
    const observed = marketLots.find((entry) => entry.listingId === selected.listingTxid
      && entry.lotIndex === selected.lotIndex);
    if (isLotTrading(lot) || observed && isLotTrading(observed)) {
      throw codedError('CANCEL_LOT_TRADING', 'selected CANCEL lot has an unconfirmed anchor spend');
    }
    return selected;
  });
}

// The minimum lot price of the rule version the agreeing nodes report for the next block (agreedRuleState: two
// thirds of them). No further request is made, so a node that drops out afterwards cannot block a LIST.
export function agreedMinimumLotSats(ruleVersion: number): bigint {
  const listingMinimum = listingMinimumForRuleVersion(ruleVersion);
  if ('reasonCode' in listingMinimum) {
    throw codedError(`LIST_${listingMinimum.reasonCode}`, 'no minimum lot price for the nodes\' rule version');
  }
  return listingMinimum.minimumLotSats;
}
