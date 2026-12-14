// The MINT key indexes this browser has given to signing, kept across reloads and tabs. The scan cursor learns an index
// only once its MINT confirms, so a page reloaded before that, or a second tab, would build the next MINT on the same
// one-time key, and the chain would show both as one buyer's. Stored: index numbers and times, under a hash of the
// wallet identity like the view key indexes; no key and no seed (AGENTS.md §7).
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { walletStorageKey } from './view-key-indexes';

const STORAGE_PREFIX = 'zsat:mint-key-indexes';
// A MINT that has not confirmed after two weeks has left the mempools (Bitcoin Core drops it after 336 hours). Its
// index is free again, so MINTs that never confirmed cannot use up the scan's gap for good.
const RESERVATION_MS = 14 * 24 * 60 * 60 * 1_000;
const MAX_STORED = 256;

type Reservation = { index: number; until: number };
export type MintKeyWallet = { network: ZsatNetwork; ownerPk: string };

// What could not be stored (storage blocked or full), kept for as long as this page lives.
const memoryReservations = new Map<string, Reservation[]>();
// The validator refuses an index handed to signing again for as long as the page lives, whichever wallet it was for.
const signedThisSession = new Set<number>();

function readReservations(storageKey: string, nowMs: number): Reservation[] {
  let value: unknown;
  try {
    value = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? 'null');
  } catch {
    value = null;
  }
  const stored = Array.isArray(value) ? value.slice(-MAX_STORED) : [];
  const byIndex = new Map<number, Reservation>();
  for (const entry of [...stored, ...(memoryReservations.get(storageKey) ?? [])]) {
    const { index, until } = (entry ?? {}) as Partial<Reservation>;
    if (!Number.isSafeInteger(index) || (index as number) < 0 || !Number.isSafeInteger(until)
      || (until as number) <= nowMs || (until as number) > nowMs + RESERVATION_MS) continue;
    byIndex.set(index as number, { index: index as number, until: until as number });
  }
  return [...byIndex.values()];
}

function writeReservations(storageKey: string, reservations: Reservation[]): void {
  memoryReservations.delete(storageKey);
  try {
    globalThis.localStorage.setItem(storageKey, JSON.stringify(reservations.slice(-MAX_STORED)));
  } catch {
    memoryReservations.set(storageKey, reservations);
  }
}

// The lowest index at or above the scan's that no MINT of this browser is using. Only the scan's gap may be skipped: a
// MINT further ahead would not be found again from the seed.
export function nextFreeMintKeyIndex(scanIndex: number, taken: ReadonlySet<number>, gapLimit: number): number {
  for (let index = scanIndex; index < scanIndex + gapLimit; index += 1) {
    if (!taken.has(index)) return index;
  }
  throw Object.assign(new Error('every MINT key index the scan would find again is in use'),
    { code: 'MINT_KEY_INDEX_USED' });
}

// Runs `build` with the index to use and records the index before returning, so nothing may ask the wallet to sign
// before this resolves. `build` must end with the draft checked; when it throws, nothing is recorded. One tab at a time
// does this; a browser without Web Locks relies on the stored record alone.
export async function withMintKeyIndex<T>(
  wallet: MintKeyWallet, scanIndex: number, gapLimit: number, build: (mintKeyIndex: number) => Promise<T>,
): Promise<{ draft: T; releaseUnsigned: () => void }> {
  const storageKey = await walletStorageKey(STORAGE_PREFIX, wallet.network, { ownerPk: wallet.ownerPk });
  const reserve = async () => {
    const taken = new Set(readReservations(storageKey, Date.now()).map(({ index }) => index));
    const index = nextFreeMintKeyIndex(scanIndex, new Set([...taken, ...signedThisSession]), gapLimit);
    const draft = await build(index);
    const nowMs = Date.now();
    signedThisSession.add(index);
    writeReservations(storageKey, [...readReservations(storageKey, nowMs).filter((entry) => entry.index !== index),
      { index, until: nowMs + RESERVATION_MS }]);
    // The wallet returned no signatures, so no transaction with this key exists outside it: other tabs and the next
    // page may use the index. This page cannot (signedThisSession).
    const releaseUnsigned = () => {
      const kept = readReservations(storageKey, Date.now()).filter((entry) => entry.index !== index);
      writeReservations(storageKey, kept);
    };
    return { draft, releaseUnsigned };
  };
  const locks = globalThis.navigator?.locks;
  return locks ? await locks.request(storageKey, reserve) : await reserve();
}
