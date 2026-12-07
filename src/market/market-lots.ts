import type { RegtestMarketSnapshot } from '../wallet/regtest-client';
import type { MarketLot } from '../pages/MarketBuyPanel';
import type { ApiListing, ApiMarketLot } from '../api/types';
import { isBuyPresignKnownNotReady, isBuyPresignReady, type BuyPresignStatuses } from './buy-presign-availability';

export function splitAmountAtomicIntoLots(amountAtomic: bigint, parts: number): bigint[] {
  if (amountAtomic < 0n || !Number.isSafeInteger(parts) || parts < 1) {
    throw new RangeError('lot amount must be nonnegative and lot count must be positive');
  }
  const baseAmountAtomic = amountAtomic / BigInt(parts);
  const remainderAtomic = amountAtomic % BigInt(parts);
  return Array.from({ length: parts }, (_, lotIndex) => (
    baseAmountAtomic + (lotIndex === 0 ? remainderAtomic : 0n)
  ));
}

export function isLotTrading(
  lot: Pick<ApiMarketLot, 'anchorSpentInMempool' | 'anchorSpendingTxid'>,
  localBuyTxid?: string | null,
): boolean {
  return lot.anchorSpentInMempool === true
    || Boolean(localBuyTxid && lot.anchorSpendingTxid === localBuyTxid);
}

export function getOpenLotAtomicByPrice(
  lots: readonly MarketLot[],
  trading: boolean,
  localBuyTxid?: string | null,
  presignStatuses?: BuyPresignStatuses,
): Record<string, string> {
  // Presignatures are read only for the selected price: the ladder leaves out a lot only when its status is known
  // and not ready (waiting for the seller, or unreadable). Selecting and signing still need it to be ready.
  return lots.filter((lot) => lot.status === 'open' && isLotTrading(lot, localBuyTxid) === trading
    && (trading || !presignStatuses || !isBuyPresignKnownNotReady(lot, presignStatuses)))
    .reduce<Record<string, string>>((totals, lot) => {
      const currentTotal = BigInt(totals[String(lot.unitPriceSats)] ?? '0');
      totals[String(lot.unitPriceSats)] = (currentTotal + BigInt(lot.valueAtomic)).toString();
      return totals;
    }, {});
}

export function getBuyableLotsAtPrice(
  lots: readonly MarketLot[],
  priceSatsPerZsat: number,
  localBuyTxid?: string | null,
  presignStatuses?: BuyPresignStatuses,
): MarketLot[] {
  return lots.filter((lot) => lot.status === 'open' && lot.unitPriceSats === priceSatsPerZsat
    && !isLotTrading(lot, localBuyTxid) && (!presignStatuses || isBuyPresignReady(lot, presignStatuses)));
}

export function getOpenLots(marketData: RegtestMarketSnapshot | null): MarketLot[] {
  return (marketData?.listings ?? [])
    .flatMap((listing) => listing.lots
      .filter((lot) => lot.status === 'open')
      .map((lot) => ({
        ...lot,
        listingId: listing.id,
        height: listing.height,
        txIndex: listing.txIndex,
        status: lot.status as MarketLot['status'],
      })))
    .sort(compareMarketLots);
}

function compareMarketLots(left: MarketLot, right: MarketLot): number {
  const heightDifference = (left.height ?? Number.MAX_SAFE_INTEGER)
    - (right.height ?? Number.MAX_SAFE_INTEGER);
  if (heightDifference !== 0) return heightDifference;
  const transactionDifference = (left.txIndex ?? Number.MAX_SAFE_INTEGER)
    - (right.txIndex ?? Number.MAX_SAFE_INTEGER);
  if (transactionDifference !== 0) return transactionDifference;
  const listingDifference = left.listingId.localeCompare(right.listingId);
  if (listingDifference !== 0) return listingDifference;
  return left.lotIndex - right.lotIndex;
}

type CancelListing = Pick<ApiListing, 'id' | 'status' | 'lots'>;
type CancelLot = NonNullable<ApiListing['lots']>[number];

// A lot of the seller's own listing is trading when its anchor spend is pending, per the listing or any node.
export function isOwnLotTrading(listingId: string, lot: CancelLot, marketLots: readonly ApiMarketLot[]): boolean {
  const marketLot = marketLots.find((current) => current.listingId === listingId
    && current.lotIndex === lot.lotIndex);
  return isLotTrading(lot) || marketLot !== undefined && isLotTrading(marketLot);
}

// A lot listed before a rule upgrade activated (validator 4f68efee0): it leaves the ladder, and the seller can only
// cancel it to get it back (full refund; the listing burn is not refunded).
export function isUpgradeExpiredLot(lot: { status: string }): boolean {
  return lot.status === 'upgrade_expired';
}

// The one rule for what may be cancelled: a lot of an open listing that is open (or expired by a rule upgrade) and
// not trading.
export function isCancellableLot(
  listings: readonly CancelListing[],
  selection: { listingTxid: string; lotIndex: number },
  marketLots: readonly ApiMarketLot[],
): boolean {
  return listings.some((listing) => listing.id === selection.listingTxid && listing.status === 'open'
    && listing.lots?.some((lot) => lot.lotIndex === selection.lotIndex
      && (lot.status === 'open' || isUpgradeExpiredLot(lot)) && !isOwnLotTrading(listing.id, lot, marketLots)));
}

// A selected lot that can never be cancelled again: its listing or the lot itself is filled, cancelled or expired
// (a lot expired by a rule upgrade is not: cancelling is how its seller gets it back). A lot that is only
// trading, or missing while the listings are being read again, may become cancellable again.
export function isSettledCancelSelection(
  listings: readonly CancelListing[],
  selection: { listingTxid: string; lotIndex: number },
): boolean {
  const listing = listings.find((current) => current.id === selection.listingTxid);
  if (!listing) return false;
  if (listing.status === 'filled' || listing.status === 'cancelled') return true;
  const lot = listing.lots?.find((current) => current.lotIndex === selection.lotIndex);
  return lot !== undefined && lot.status !== 'open' && !isUpgradeExpiredLot(lot);
}
