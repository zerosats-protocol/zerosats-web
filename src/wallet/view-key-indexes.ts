import { nextViewKeyIndex, validateOperationalViewKeyIndex } from 'zerosats-validator/consensus/browser';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

const memoryIndexes = new Map<string, number[]>();

// View keys start at 1 (0 is the identity address); voucher-buy spend keys start at 0 (validator 2b4200fc8).
type KeyKind = 'view' | 'voucher';
const STORAGE_PREFIX: Record<KeyKind, string> = { view: 'zsat:view-key-indexes', voucher: 'zsat:voucher-key-indexes' };
const validateIndex: Record<KeyKind, (index: number) => number> = {
  view: validateOperationalViewKeyIndex,
  voucher: validateVoucherKeyIndex,
};

export async function getUsedViewKeyIndexes(
  network: ZsatNetwork,
  identity: { ownerPk?: string; zsatAddress?: string },
): Promise<number[]> {
  const storageKey = await createStorageKey(network, identity);
  return readIndexes(storageKey);
}

export async function reserveNextViewKeyIndex(
  network: ZsatNetwork,
  identity: { ownerPk?: string; zsatAddress?: string },
): Promise<{ keyIndex: number; usedViewKeyIndexes: number[] }> {
  const storageKey = await createStorageKey(network, identity);
  const usedViewKeyIndexes = readIndexes(storageKey);
  const keyIndex = validateOperationalViewKeyIndex(nextViewKeyIndex(usedViewKeyIndexes));
  const nextIndexes = [...usedViewKeyIndexes, keyIndex];
  writeIndexes(storageKey, nextIndexes);
  return { keyIndex, usedViewKeyIndexes: nextIndexes };
}

// Called only after the transaction that used keyIndex was broadcast, so a failed build never consumes an index.
export async function recordUsedViewKeyIndex(
  network: ZsatNetwork,
  identity: { ownerPk?: string; zsatAddress?: string },
  keyIndex: number,
): Promise<number[]> {
  const storageKey = await createStorageKey(network, identity);
  const usedViewKeyIndexes = readIndexes(storageKey);
  const validIndex = validateOperationalViewKeyIndex(keyIndex);
  if (usedViewKeyIndexes.includes(validIndex)) return usedViewKeyIndexes;
  const nextIndexes = [...usedViewKeyIndexes, validIndex];
  writeIndexes(storageKey, nextIndexes);
  return nextIndexes;
}

async function createStorageKey(
  network: ZsatNetwork,
  identity: { ownerPk?: string; zsatAddress?: string },
  kind: KeyKind = 'view',
): Promise<string> {
  return walletStorageKey(STORAGE_PREFIX[kind], network, identity);
}

// Local wallet data is namespaced by network and a hash of the wallet identity, never the identity itself.
export async function walletStorageKey(
  prefix: string,
  network: ZsatNetwork,
  identity: { ownerPk?: string; zsatAddress?: string },
): Promise<string> {
  const identityValue = identity.ownerPk ?? identity.zsatAddress;
  if (!identityValue) throw new TypeError('Wallet identity is required for view key indexes.');
  const identityBytes = new TextEncoder().encode(identityValue);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', identityBytes);
  const identityHash = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return `${prefix}:${network}:${identityHash}`;
}

function readIndexes(storageKey: string, kind: KeyKind = 'view'): number[] {
  let storedValue: string | null = null;
  try {
    storedValue = globalThis.localStorage?.getItem(storageKey) ?? null;
  } catch {
    return [...(memoryIndexes.get(storageKey) ?? [])];
  }
  if (storedValue === null) return [...(memoryIndexes.get(storageKey) ?? [])];
  try {
    const parsedValue: unknown = JSON.parse(storedValue);
    if (!Array.isArray(parsedValue)) throw new TypeError('Stored view indexes must be an array.');
    const validIndexes = parsedValue.map((index) => validateStoredIndex(index, kind));
    memoryIndexes.set(storageKey, validIndexes);
    return [...validIndexes];
  } catch {
    memoryIndexes.delete(storageKey);
    return [];
  }
}

function validateStoredIndex(value: unknown, kind: KeyKind): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new TypeError('Stored key index must be a safe integer.');
  }
  return validateIndex[kind](value);
}

function validateVoucherKeyIndex(index: number): number {
  if (!Number.isSafeInteger(index) || index < 0) throw new RangeError('Voucher key index must be a whole number.');
  return index;
}

export async function getUsedVoucherKeyIndexes(
  network: ZsatNetwork,
  identity: { ownerPk?: string; zsatAddress?: string },
): Promise<number[]> {
  return readIndexes(await createStorageKey(network, identity, 'voucher'), 'voucher');
}

// Like recordUsedViewKeyIndex: only after the purchase was broadcast. A seed-only restore finds these keys again
// with the validator's scanVoucherBuyKeys, so this list is a cache, not the only record.
export async function recordUsedVoucherKeyIndex(
  network: ZsatNetwork,
  identity: { ownerPk?: string; zsatAddress?: string },
  keyIndex: number,
): Promise<number[]> {
  const storageKey = await createStorageKey(network, identity, 'voucher');
  const usedIndexes = readIndexes(storageKey, 'voucher');
  const validIndex = validateVoucherKeyIndex(keyIndex);
  if (usedIndexes.includes(validIndex)) return usedIndexes;
  const nextIndexes = [...usedIndexes, validIndex];
  writeIndexes(storageKey, nextIndexes);
  return nextIndexes;
}

function writeIndexes(storageKey: string, indexes: number[]): void {
  memoryIndexes.set(storageKey, [...indexes]);
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(indexes));
  } catch {
    // The in-memory entry remains available when browser persistence is blocked.
  }
}
