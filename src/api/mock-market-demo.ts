import type { MockMarketStore } from './mock-market';
import { getMarketOpeningPrice } from '../market/opening-price';
import { createDemoExampleListings, isDemoExampleLotId } from './mock-market-examples';
import type { NodeSnapshot } from '../node/snapshot-types';

export function seedDemoExampleListings(store: MockMarketStore, snapshot: NodeSnapshot): void {
  const openingPriceSatsPerZsat = getMarketOpeningPrice(snapshot.mintedShares);
  const examples = createDemoExampleListings(openingPriceSatsPerZsat, snapshot.height);
  if (examples !== null) store.addInitialData(examples);
}

export function hasDemoExampleLot(lotIds: readonly string[]): boolean {
  return lotIds.some(isDemoExampleLotId);
}
