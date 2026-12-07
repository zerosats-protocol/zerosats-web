import type { NodeApiClient } from '../api/node-client';
import type { MarketLot } from '../pages/MarketBuyPanel';

export type BuyPresignStatus = 'ready' | 'waiting' | 'error';
export type BuyPresignStatuses = Record<string, BuyPresignStatus>;

export function marketLotKey(lot: Pick<MarketLot, 'listingId' | 'lotIndex'>): string {
  return `${lot.listingId}:${lot.lotIndex}`;
}

// BUY accepts a verified presignature from any agreeing node. Read that same set of nodes, once per listing.
export async function readBuyPresignAvailability(
  nodes: readonly NodeApiClient[],
  lots: readonly Pick<MarketLot, 'listingId' | 'lotIndex'>[],
): Promise<BuyPresignStatuses> {
  const listingIds = [...new Set(lots.map((lot) => lot.listingId))];
  const responses = await Promise.all(listingIds.map(async (listingId) => ({
    listingId,
    results: await Promise.allSettled(nodes.map((node) => node.listingPresigs(listingId))),
  })));
  const statuses: BuyPresignStatuses = {};
  for (const lot of lots) {
    const results = responses.find((entry) => entry.listingId === lot.listingId)?.results ?? [];
    const ready = results.some((result) => result.status === 'fulfilled'
      && result.value.presigs.some((presign) => presign.lotIndex === lot.lotIndex));
    const failed = results.length === 0 || results.some((result) => result.status === 'rejected');
    statuses[marketLotKey(lot)] = ready ? 'ready' : failed ? 'error' : 'waiting';
  }
  return statuses;
}

export function isBuyPresignReady(lot: Pick<MarketLot, 'listingId' | 'lotIndex'>,
  statuses: BuyPresignStatuses): boolean {
  return statuses[marketLotKey(lot)] === 'ready';
}

export function isBuyPresignKnownNotReady(lot: Pick<MarketLot, 'listingId' | 'lotIndex'>,
  statuses: BuyPresignStatuses): boolean {
  const status = statuses[marketLotKey(lot)];
  return status !== undefined && status !== 'ready';
}
