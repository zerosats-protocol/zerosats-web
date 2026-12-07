import { useEffect, useState } from 'preact/hooks';
import type { ApiListing } from '../api/types';
import type { SelectedMarketLot } from '../wallet/node-market-validation';
import { isSettledCancelSelection } from './market-lots';
import { getActiveDerivedWallet } from '../wallet/derived-wallet-state';

export function useCancelLotSelection(listings: ApiListing[]) {
  const [selectedCancelLots, setSelectedCancelLots] = useState<SelectedMarketLot[]>([]);

  // A refresh drops only lots that can never be cancelled again. A lot that is trading for a moment, or missing while
  // the listings are read again, stays selected: dropping it here would let a CANCEL go out for fewer lots than the
  // seller chose without telling them. submitCancel narrows the selection, with a message, when it must.
  useEffect(() => {
    setSelectedCancelLots((selected) => selected.filter((lot) => !isSettledCancelSelection(listings, lot)));
  }, [listings]);

  // A selection belongs to the wallet that made it: another account never inherits lots it did not pick.
  const ownerPk = getActiveDerivedWallet()?.ownerPk ?? null;
  useEffect(() => {
    setSelectedCancelLots([]);
  }, [ownerPk]);

  const toggleCancelLot = (lot: SelectedMarketLot) => {
    setSelectedCancelLots((current) => current.some((selected) =>
      selected.listingTxid === lot.listingTxid && selected.lotIndex === lot.lotIndex)
      ? current.filter((selected) => selected.listingTxid !== lot.listingTxid
        || selected.lotIndex !== lot.lotIndex) : [...current, lot]);
  };

  return {
    selectedCancelLots,
    toggleCancelLot,
    clearCancelLots: () => setSelectedCancelLots([]),
    narrowCancelLots: (lots: SelectedMarketLot[]) => setSelectedCancelLots(lots),
  };
}
