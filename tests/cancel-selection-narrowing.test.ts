import { describe, expect, it } from 'vitest';
import { getMockSnapshot } from '../src/api/mock-api';
import type { ApiListing, ApiMarketLot, TransactionSummary } from '../src/api/types';
import { isSettledCancelSelection } from '../src/market/market-lots';
import { createMarketTransactionHandlers } from '../src/market/use-market-transactions';
import type { SelectedMarketLot } from '../src/wallet/node-market-validation';

const listingTxid = 'ab'.repeat(32);
const otherListingTxid = 'cd'.repeat(32);
const openListing = {
  id: listingTxid,
  status: 'open',
  lots: [
    { lotIndex: 0, valueAtomic: '1', status: 'open' },
    { lotIndex: 1, valueAtomic: '1', status: 'open' },
    { lotIndex: 2, valueAtomic: '1', status: 'filled' },
    { lotIndex: 3, valueAtomic: '1', status: 'cancelled' },
    { lotIndex: 4, valueAtomic: '1', status: 'upgrade_expired' },
  ],
} as unknown as ApiListing;
const bothLots: SelectedMarketLot[] = [{ listingTxid, lotIndex: 0 }, { listingTxid, lotIndex: 1 }];
// The node reports lot 1's anchor spent by an unconfirmed transaction: it is trading, not cancellable right now.
const lotOneTrading = [
  { listingId: listingTxid, lotIndex: 1, anchorSpentInMempool: true },
] as unknown as ApiMarketLot[];

describe('settled cancel selections', () => {
  it('drops only lots that can never be cancelled again', () => {
    const settled = [0, 1, 2, 3, 4].map((lotIndex) => (
      isSettledCancelSelection([openListing], { listingTxid, lotIndex })));
    // Lot 4 expired with a rule upgrade: cancelling it is how the seller gets it back, so it stays selectable.
    expect(settled).toEqual([false, false, true, true, false]);
  });

  it('keeps a lot whose listing is missing from a refresh, and drops one of a filled or cancelled listing', () => {
    expect(isSettledCancelSelection([], { listingTxid, lotIndex: 0 })).toBe(false);
    expect(isSettledCancelSelection([openListing], { listingTxid: otherListingTxid, lotIndex: 0 })).toBe(false);
    expect(isSettledCancelSelection([{ ...openListing, status: 'filled' }], { listingTxid, lotIndex: 0 })).toBe(true);
    expect(isSettledCancelSelection([{ ...openListing, status: 'cancelled' }], { listingTxid, lotIndex: 1 }))
      .toBe(true);
  });
});

function cancelHandlers(selectedCancelLots: SelectedMarketLot[], marketLots: ApiMarketLot[]) {
  const sent: TransactionSummary[] = [];
  const narrowed: SelectedMarketLot[][] = [];
  const errors: string[] = [];
  const handlers = createMarketTransactionHandlers({
    snapshot: getMockSnapshot(),
    t: (key) => key,
    onTransaction: (summary) => sent.push(summary),
    priceSatsPerZsat: 120,
    listingLotsAtomic: [100_000_000_000n],
    currentPriceSatsPerZsat: 120,
    privacy: 'semi',
    listVoucherRequirement: 1n,
    selectedLots: [],
    lotsAtSelectedPrice: [],
    referralCode: '',
    referralCheck: { status: 'empty', payoutScriptHex: '' },
    ownListings: [openListing],
    marketLots,
    selectedCancelLots,
    onListConfirmed: () => {},
    onBuyConfirmed: () => {},
    onCancelConfirmed: () => {},
    onCancelSelectionNarrowed: (lots) => narrowed.push(lots),
    onError: (message) => errors.push(message),
  });
  return { handlers, sent, narrowed, errors };
}

describe('submitting a multi-lot CANCEL', () => {
  it('sends every selected lot when all of them can be cancelled', () => {
    const { handlers, sent, narrowed, errors } = cancelHandlers(bothLots, []);
    handlers.submitCancel();
    expect(sent.map((summary) => summary.marketCancelLots)).toEqual([bothLots]);
    expect(narrowed).toEqual([]);
    expect(errors).toEqual([]);
  });

  it('never sends fewer lots than selected: it narrows the selection and asks to submit again', () => {
    const { handlers, sent, narrowed, errors } = cancelHandlers(bothLots, lotOneTrading);
    handlers.submitCancel();
    expect(sent).toEqual([]);
    expect(narrowed).toEqual([[{ listingTxid, lotIndex: 0 }]]);
    expect(errors).toEqual(['errors.cancelSelectionNarrowed']);

    const resubmitted = cancelHandlers(narrowed[0], lotOneTrading);
    resubmitted.handlers.submitCancel();
    expect(resubmitted.sent.map((summary) => summary.marketCancelLots)).toEqual([[{ listingTxid, lotIndex: 0 }]]);
  });

  it('reports a lot that is no longer open when nothing selected can be cancelled', () => {
    const { handlers, sent, narrowed, errors } = cancelHandlers([{ listingTxid, lotIndex: 2 }], []);
    handlers.submitCancel();
    expect(sent).toEqual([]);
    expect(narrowed).toEqual([]);
    expect(errors).toEqual(['errors.cancelLotNotOpen']);
  });
});
