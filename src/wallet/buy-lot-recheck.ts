import type { TransactionSummary } from '../api/types';
import { getNodeMarketLots } from '../api/node-market-lots';
import { replaceTakenLots } from '../market/lot-replacement';
import { codedError } from './node-transaction-shared';

// A confirmed lot another buyer took since it was selected is swapped for an open one of the same size and price.
// listedHeights: each lot's listing height as the agreeing nodes give it in this read (null where they do not agree),
// which ordered it by age; the BUY's proof must show the same (buy-confirmed-terms.ts, scan v2 item 8).
export async function stillBuyableLots(summary: TransactionSummary):
  Promise<{ ids: string[]; listedHeights: ReadonlyMap<string, number | null> }> {
  const selectedIds = summary.marketLotIds;
  const valuesAtomic = summary.marketLotValuesAtomic;
  const unitPriceSats = summary.marketPriceSatsPerZsat;
  if (selectedIds === undefined || valuesAtomic?.length !== selectedIds.length || unitPriceSats === undefined) {
    throw codedError('TRANSACTION_SUMMARY_INVALID', 'BUY summary is missing its lot amounts or price');
  }
  const confirmedLots = selectedIds.map((key, index) => ({
    key, valueAtomic: valuesAtomic[index], unitPriceSats: Number(unitPriceSats),
  }));
  const fresh = await getNodeMarketLots();
  const ids = replaceTakenLots(confirmedLots, fresh).keys;
  return { ids, listedHeights: new Map(fresh.map((lot) => [`${lot.listingId}:${lot.lotIndex}`, lot.height])) };
}
