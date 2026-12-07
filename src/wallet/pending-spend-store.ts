// What survives a page reload of the pending-spend marks (pending-note-spends.ts): for each note this wallet spent in
// an unconfirmed transaction, an opaque tag and the time the mark lapses. A tag is HMAC-SHA-256 of the note's
// commitment under a key derived from the wallet seed, so the stored value names no note, address or amount and
// cannot be matched to chain data without the seed (AGENTS.md §7: nothing about the wallet's notes is persisted).
// What storage does reveal is how many spends of this wallet are pending on this device, and until when.
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { walletStorageKey } from './view-key-indexes';

const STORAGE_PREFIX = 'zsat:pending-spends';
const TAG_KEY_DOMAIN = 'zsat:pending-note-spend:v1:';
// A wallet spends at most a few notes at a time; anything beyond this many entries is not ours.
const MAX_STORED_TAGS = 256;

export type PendingSpendWallet = { network: ZsatNetwork; ownerPk: string; seedHex: string };
export type StoredPendingTag = { tag: string; until: number };
export type PendingSpendTags = { storageKey: string; tagByCommitment: Map<string, string> };

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function createPendingSpendTags(
  wallet: PendingSpendWallet,
  commitments: readonly string[],
): Promise<PendingSpendTags> {
  const subtle = globalThis.crypto.subtle;
  const encoder = new TextEncoder();
  const keyBytes = await subtle.digest('SHA-256', encoder.encode(`${TAG_KEY_DOMAIN}${wallet.seedHex}`));
  const key = await subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const tagByCommitment = new Map<string, string>();
  for (const commitment of commitments) {
    tagByCommitment.set(commitment, hex(await subtle.sign('HMAC', key, encoder.encode(commitment))));
  }
  const storageKey = await walletStorageKey(STORAGE_PREFIX, wallet.network, { ownerPk: wallet.ownerPk });
  return { storageKey, tagByCommitment };
}

// The stored marks that have not lapsed. Anything malformed is dropped: a stored value never widens what is held.
export function readStoredPendingTags(storageKey: string, nowMs: number): StoredPendingTag[] {
  let value: unknown;
  try {
    value = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? '[]');
  } catch {
    // Storage unavailable or its content unreadable: the marks then live in this page's memory only.
    return [];
  }
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_STORED_TAGS).filter((entry): entry is StoredPendingTag => (
    typeof entry === 'object' && entry !== null
    && typeof (entry as StoredPendingTag).tag === 'string' && /^[0-9a-f]{64}$/.test((entry as StoredPendingTag).tag)
    && Number.isSafeInteger((entry as StoredPendingTag).until) && (entry as StoredPendingTag).until > nowMs
  ));
}

export function writeStoredPendingTags(storageKey: string, entries: readonly StoredPendingTag[]): void {
  try {
    if (entries.length === 0) globalThis.localStorage?.removeItem(storageKey);
    else globalThis.localStorage?.setItem(storageKey, JSON.stringify(entries.slice(-MAX_STORED_TAGS)));
  } catch {
    // Storage unavailable or full: the marks still hold in this page's memory until it is reloaded.
  }
}
