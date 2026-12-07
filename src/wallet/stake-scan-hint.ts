import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { walletStorageKey } from './view-key-indexes';

// The end of the highest refund-key window in which this browser last recognized one of the wallet's stakes. A hint
// only: it makes the next scan reach that far before its gap can end it, but whether a stake is the wallet's is always
// decided again by isOwnStake. Holds a key index, no key material.
const STORAGE_PREFIX = 'zsat:stake-refund-scan-hint';

export async function readStakeScanHint(
  network: ZsatNetwork, ownerPk: string, maxIndex: number,
): Promise<number> {
  const storageKey = await walletStorageKey(STORAGE_PREFIX, network, { ownerPk });
  let stored: string | null = null;
  try {
    stored = globalThis.localStorage?.getItem(storageKey) ?? null;
  } catch {
    return 0;
  }
  if (stored === null || !/^[1-9][0-9]{0,9}$/.test(stored)) return 0;
  const index = Number(stored);
  return index <= maxIndex ? index : 0;
}

// B4: stakes found by their STAKE txid past the automatic scan's bound, each with the first index of the refund-key
// window it was recognized in, so the next scans check that one window again instead of searching. Ids and indexes
// only, no key material; whether the stake is the wallet's is decided again by isOwnStake every time.
const MANUAL_PREFIX = 'zsat:stake-manual-windows';
export type ManualStakeWindow = { stakeTxid: string; firstRefundKeyIndex: number };

export async function readManualStakeWindows(network: ZsatNetwork, ownerPk: string): Promise<ManualStakeWindow[]> {
  const storageKey = await walletStorageKey(MANUAL_PREFIX, network, { ownerPk });
  try {
    const stored: unknown = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? '[]');
    return Array.isArray(stored) ? stored.filter((entry): entry is ManualStakeWindow =>
      typeof entry?.stakeTxid === 'string' && /^[0-9a-f]{64}$/.test(entry.stakeTxid)
      && Number.isSafeInteger(entry.firstRefundKeyIndex) && entry.firstRefundKeyIndex >= 1) : [];
  } catch {
    return [];
  }
}

export async function rememberManualStakeWindow(
  network: ZsatNetwork, ownerPk: string, window: ManualStakeWindow,
): Promise<void> {
  const storageKey = await walletStorageKey(MANUAL_PREFIX, network, { ownerPk });
  const others = (await readManualStakeWindows(network, ownerPk))
    .filter((entry) => entry.stakeTxid !== window.stakeTxid);
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify([...others, window]));
  } catch (error) {
    console.warn('Unable to remember the stake found by its txid.', error);
  }
}

export async function rememberStakeScanHint(network: ZsatNetwork, ownerPk: string, index: number): Promise<void> {
  const storageKey = await walletStorageKey(STORAGE_PREFIX, network, { ownerPk });
  try {
    globalThis.localStorage?.setItem(storageKey, String(index));
  } catch (error) {
    // Storage full or blocked: the next scan still finds the stake when its index is within the gap.
    console.warn('Unable to remember the stake scan hint.', error);
  }
}
