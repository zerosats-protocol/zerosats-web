import { MAX_LIST_LOTS, type ZsatNetwork } from 'zerosats-validator/consensus/params';
import type { ApiListing } from '../api/types';
import { walletStorageKey } from './view-key-indexes';

const STORAGE_PREFIX = 'zsat:pending-listings';
type Identity = { ownerPk?: string; zsatAddress?: string };
type LocalListing = { id: string; amountAtomic: string; priceSatsPerZsat: string; lotCount: number };

export async function readLocalListings(network: ZsatNetwork, identity: Identity): Promise<ApiListing[]> {
  const key = await walletStorageKey(STORAGE_PREFIX, network, identity);
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(key) ?? '[]');
    if (!Array.isArray(value)) return [];
    return value.flatMap((item: LocalListing) => {
      if (!item || !/^[0-9a-f]{64}$/.test(item.id) || !/^[1-9]\d*$/.test(item.amountAtomic)
        || !/^[1-9]\d*$/.test(item.priceSatsPerZsat)
        || !Number.isSafeInteger(item.lotCount) || item.lotCount < 1 || item.lotCount > MAX_LIST_LOTS) return [];
      return [{ id: item.id, amountAtomic: BigInt(item.amountAtomic),
        priceSatsPerZsat: BigInt(item.priceSatsPerZsat), lotCount: item.lotCount, status: 'pending' as const }];
    });
  } catch {
    return [];
  }
}

export async function rememberLocalListing(network: ZsatNetwork, identity: Identity, listing: ApiListing) {
  const key = await walletStorageKey(STORAGE_PREFIX, network, identity);
  const entries = (await readLocalListings(network, identity)).filter((entry) => entry.id !== listing.id);
  entries.push(listing);
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(entries.map((entry) => ({
      id: entry.id, amountAtomic: entry.amountAtomic.toString(),
      priceSatsPerZsat: entry.priceSatsPerZsat.toString(), lotCount: entry.lotCount,
    }))));
  } catch {
    // Browser storage may be unavailable; the signed presignature queue remains the upload source.
  }
}

export async function mergeLocalListings(
  network: ZsatNetwork, identity: Identity, scanned: ApiListing[],
): Promise<ApiListing[]> {
  const local = await readLocalListings(network, identity);
  const scannedIds = new Set(scanned.map((listing) => listing.id));
  const pending = local.filter((listing) => !scannedIds.has(listing.id));
  if (pending.length !== local.length) {
    const key = await walletStorageKey(STORAGE_PREFIX, network, identity);
    try {
      globalThis.localStorage?.setItem(key, JSON.stringify(pending.map((entry) => ({
        id: entry.id, amountAtomic: entry.amountAtomic.toString(),
        priceSatsPerZsat: entry.priceSatsPerZsat.toString(), lotCount: entry.lotCount,
      }))));
    } catch {
      // A failed storage write cannot cause a duplicate display: scanned records take precedence.
    }
  }
  return [...scanned, ...pending];
}

// Removes the locally remembered listings whose transaction is in a scanned block without having become one of the
// wallet's listings. A transaction the scan has not seen yet stays pending.
export async function forgetRejectedLocalListings(
  network: ZsatNetwork,
  identity: Identity,
  confirmedTxids: { has(txid: string): boolean },
  ownListingTxids: { has(txid: string): boolean },
): Promise<void> {
  const local = await readLocalListings(network, identity);
  const kept = local.filter((listing) => !confirmedTxids.has(listing.id) || ownListingTxids.has(listing.id));
  if (kept.length === local.length) return;
  const key = await walletStorageKey(STORAGE_PREFIX, network, identity);
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(kept.map((entry) => ({
      id: entry.id, amountAtomic: entry.amountAtomic.toString(),
      priceSatsPerZsat: entry.priceSatsPerZsat.toString(), lotCount: entry.lotCount,
    }))));
  } catch {
    // Storage unavailable: nothing was remembered there, so there is nothing to forget.
  }
}
