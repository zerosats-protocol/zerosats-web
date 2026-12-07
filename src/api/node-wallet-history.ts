// The connected wallet's history in nodes mode: the current scan cursor plus this browser's own LIST transactions that
// are not yet confirmed. Loaded on first use, so the scanner stays out of the entry bundle.
import { ACTIVE_NETWORK } from '../node/network';
import { getActiveDerivedWallet } from '../wallet/key-derivation';
import { forgetLocalBuys, readLocalBuys } from '../wallet/local-buys';
import { readLocalListings } from '../wallet/local-listings';
import { deriveWalletHistory, type PendingHistoryEntry, type WalletHistoryEntry } from '../wallet/wallet-history';
import { withAgreedBuyPrices } from './buy-price-agreement';
import { getAgreeingNodesForWallet } from './node-data-source';
import { readNodeWalletCursor } from './node-wallet-balance';

// A BUY this page sent shows as pending with its quoted amounts (memory only) until its block is scanned.
export async function readNodeWalletHistory(): Promise<WalletHistoryEntry[]> {
  const cursor = await readNodeWalletCursor();
  const derived = getActiveDerivedWallet();
  if (!derived) return [];
  const localListings = await readLocalListings(ACTIVE_NETWORK, { ownerPk: derived.ownerPk });
  const pending = localListings.map((listing): PendingHistoryEntry => ({
    kind: 'list',
    txid: listing.id,
    lotCount: listing.lotCount,
    amountAtomic: listing.amountAtomic,
    unitPriceSats: listing.priceSatsPerZsat,
  }));
  const { nodes } = await getAgreeingNodesForWallet();
  const notes = await withAgreedBuyPrices(cursor.notes, nodes);
  const history = deriveWalletHistory({ ...cursor, notes }, [...readLocalBuys(derived.ownerPk), ...pending]);
  forgetLocalBuys(new Set(history.filter((entry) => entry.status === 'confirmed').map((entry) => entry.txid)));
  return history;
}
