import { describe, expect, it } from 'vitest';
import type { ApiListing, ApiMarketLot } from '../src/api/types';
import { isCancellableLot } from '../src/market/market-lots';

const listingTxid = 'ab'.repeat(32);
const listing = {
  id: listingTxid,
  status: 'open',
  lots: [
    { lotIndex: 0, valueAtomic: '1', status: 'open' },
    { lotIndex: 1, valueAtomic: '1', status: 'filled' },
    { lotIndex: 2, valueAtomic: '1', status: 'open', anchorSpentInMempool: true },
    { lotIndex: 3, valueAtomic: '1', status: 'open' },
  ],
} as unknown as ApiListing;
const marketLots = [{ listingId: listingTxid, lotIndex: 3, anchorSpentInMempool: true }] as unknown as ApiMarketLot[];

describe('cancellable lots', () => {
  it('allows only open lots of open listings that no listing or node marks as trading', () => {
    const result = [0, 1, 2, 3, 4].map((lotIndex) => isCancellableLot(
      [listing], { listingTxid, lotIndex }, marketLots,
    ));
    expect(result).toEqual([true, false, false, false, false]);
    expect(isCancellableLot([{ ...listing, status: 'pending' }], { listingTxid, lotIndex: 0 }, [])).toBe(false);
    expect(isCancellableLot([listing], { listingTxid: 'cd'.repeat(32), lotIndex: 0 }, [])).toBe(false);
  });
});
