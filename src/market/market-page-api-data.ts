import type { ApiBalance, ApiListing, ApiMarketLot, ApiNetworkStatus, ZsatApi } from '../api';
import { NodeApiError, SITE_MODULE_UNAVAILABLE } from '../api/node-client-errors';

export interface MarketPageApiData {
  // null when the ladder could not be read: the page keeps the lots it has and says the read failed.
  openLots: ApiMarketLot[] | null;
  // The node holds more lots than were read (ApiMarketLadder.capped); false when the ladder could not be read.
  openLotsCapped: boolean;
  // SITE_MODULE_UNAVAILABLE when the ladder could not be read because part of the site did not load; otherwise null.
  openLotsReadErrorCode: string | null;
  ownListings: ApiListing[];
  ownListingsReadFailed: boolean;
  balance: ApiBalance | null;
  networkStatus: ApiNetworkStatus | null;
}

// onOpenLots gets the open lots as soon as they arrive, so the ladder fills in without waiting for the balance and
// the network status. A failed ladder read does not stop the seller's own listings from loading: cancelling does not
// depend on the ladder (Fable review 2026-11-25, C6), and the CANCEL is checked against agreed state when built.
export async function readMarketPageApiData(
  api: ZsatApi,
  walletConnected: boolean,
  previousOwnListings: ApiListing[],
  onOpenLots: (openLots: ApiMarketLot[]) => void = () => undefined,
): Promise<MarketPageApiData> {
  let openLotsReadErrorCode: string | null = null;
  const [ladder, balance, networkStatus] = await Promise.all([
    api.getMarketLadder().then((read) => {
      onOpenLots(read.lots);
      return read;
    }, (error: unknown) => {
      if (error instanceof NodeApiError && error.code === SITE_MODULE_UNAVAILABLE) openLotsReadErrorCode = error.code;
      return null;
    }),
    api.getBalance().catch(() => null),
    api.getNetworkStatus().catch(() => null),
  ]);
  const openLots = ladder?.lots ?? null;
  const openLotsCapped = ladder?.capped ?? false;
  if (!walletConnected) {
    return {
      openLots,
      openLotsCapped,
      openLotsReadErrorCode,
      ownListings: [],
      ownListingsReadFailed: false,
      balance,
      networkStatus,
    };
  }
  try {
    const ownListings = await api.getMyListings();
    return {
      openLots,
      openLotsCapped,
      openLotsReadErrorCode,
      ownListings,
      ownListingsReadFailed: false,
      balance,
      networkStatus,
    };
  } catch {
    return {
      openLots,
      openLotsCapped,
      openLotsReadErrorCode,
      ownListings: previousOwnListings,
      ownListingsReadFailed: true,
      balance,
      networkStatus,
    };
  }
}
