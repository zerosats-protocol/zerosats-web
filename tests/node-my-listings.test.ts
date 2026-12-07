import { describe, expect, it } from 'vitest';
import { projectNodeMyListings } from '../src/api/node-my-listings';

describe('nodes mode my listings projection', () => {
  it('keeps a listing open when one of its two lots remains open', () => {
    const listingTxid = 'a'.repeat(64);
    const listings = projectNodeMyListings(
      [{ listingTxid }],
      [{
        id: listingTxid,
        lots: [
          { lotIndex: 0, valueAtomic: '500000000', unitPriceSats: 120, status: 'open' },
          { lotIndex: 1, valueAtomic: '500000000', unitPriceSats: 120, status: 'filled' },
        ],
      }],
    );

    expect(listings).toEqual([{
      id: listingTxid,
      priceSatsPerZsat: 120n,
      amountAtomic: 1_000_000_000n,
      lotCount: 2,
      status: 'open',
      lots: [
        { lotIndex: 0, valueAtomic: '500000000', status: 'open' },
        { lotIndex: 1, valueAtomic: '500000000', status: 'filled' },
      ],
    }]);
  });

  it('marks a listing filled when every lot is filled', () => {
    const listingTxid = 'b'.repeat(64);
    const listings = projectNodeMyListings(
      [{ listingTxid }],
      [{
        id: listingTxid,
        lots: [
          { lotIndex: 0, valueAtomic: '250000000', unitPriceSats: 95, status: 'filled' },
        ],
      }],
    );

    expect(listings[0]).toEqual({
      id: listingTxid,
      priceSatsPerZsat: 95n,
      amountAtomic: 250_000_000n,
      lotCount: 1,
      status: 'filled',
      lots: [{ lotIndex: 0, valueAtomic: '250000000', status: 'filled' }],
    });
  });

  it('returns no listings for an empty scan cursor', () => {
    expect(projectNodeMyListings([], [])).toEqual([]);
  });

  it('rejects noncanonical lot amounts from node status', () => {
    const listingTxid = 'c'.repeat(64);
    expect(projectNodeMyListings([{ listingTxid }], [{ id: listingTxid, lots: [
      { lotIndex: 0, valueAtomic: '0500000000', unitPriceSats: 120, status: 'open' },
    ] }])).toEqual([]);
    expect(projectNodeMyListings([{ listingTxid }], [{ id: listingTxid, lots: [
      { lotIndex: 0, valueAtomic: '500000000', unitPriceSats: 120, status: 'open' },
    ] }])[0].lots?.[0].valueAtomic).toBe('500000000');
  });
});
