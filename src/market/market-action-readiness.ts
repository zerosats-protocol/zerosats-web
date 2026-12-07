// When LIST, BUY and CANCEL can be sent from the market page, and what the panels say while they cannot.
// - transactionsSupported: a nodes build, or the demo build. Any other build shows example data and says that market
//   transactions are for the example mode only. A nodes build never says that (CTO, 2026-11-25: it showed on the live
//   site while the price loaded).
// - LIST and BUY need the current price (the burn and the quote). Until it arrives, an open market says it is reading
//   it, unless the price read failed (the page shows that already).
// - A CANCEL needs only the seller's own listings, not the price.
export function marketActionReadiness(input: {
  transactionsSupported: boolean;
  marketOpen: boolean;
  currentPrice: number | null;
  priceErrorCode: string | null;
  ownListingsLoading: boolean;
}): { submitAvailable: boolean; cancelAvailable: boolean; noteKey: string | null } {
  const priceLoading = input.marketOpen && input.currentPrice === null && input.priceErrorCode === null;
  return {
    submitAvailable: input.transactionsSupported && input.currentPrice !== null,
    cancelAvailable: input.transactionsSupported && !input.ownListingsLoading,
    noteKey: !input.transactionsSupported ? 'market.demoOnlyAction' : priceLoading ? 'market.priceLoading' : null,
  };
}
