import { NETWORK_MARKET_PARAMETERS, NETWORK_MINT_PARAMETERS } from 'zerosats-validator/consensus/params';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

// Browser-side data about one chain (view and voucher key indexes, pending listings and presignatures, a pending
// referral code) belongs to that chain's history. A signet reset keeps the network name but starts a new chain, so the
// data is keyed by a fingerprint of the network's validator parameters: network, mint start height and a hash of the
// mint and market parameters. Nothing here is secret: the keys derive from a signature and are never stored.
const NETWORK_CACHE_PREFIXES = [
  'zsat:view-key-indexes',
  'zsat:voucher-key-indexes',
  'zsat:mint-key-indexes',
  'zsat:pending-listings',
  'zsat:anchor-presigns',
  'zsat:scan-cursor',
] as const;

function fingerprintStorageKey(network: ZsatNetwork): string {
  return `zerosats.networkFingerprint.${network}`;
}

// A key sorted, bigint-safe JSON text, so the same parameters always give the same text.
function canonicalText(value: unknown): string {
  if (typeof value === 'bigint') return `"${value.toString()}n"`;
  if (Array.isArray(value)) return `[${value.map(canonicalText).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalText((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

// FNV-1a over the text: a change detector, not a security hash.
function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function networkFingerprint(network: ZsatNetwork): string {
  const mint = NETWORK_MINT_PARAMETERS[network] as { mintStartHeight?: number | null };
  const startHeight = mint.mintStartHeight ?? 'none';
  const parameters = canonicalText({
    mint: NETWORK_MINT_PARAMETERS[network], market: NETWORK_MARKET_PARAMETERS[network],
  });
  return `${network}:${startHeight}:${shortHash(parameters)}`;
}

function isNetworkCacheKey(key: string, network: ZsatNetwork): boolean {
  return key === `zerosats.pendingReferralCode.${network}`
    || NETWORK_CACHE_PREFIXES.some((prefix) => key.startsWith(`${prefix}:${network}:`));
}

// Drops this network's cached browser data when its parameters differ from the ones the data was written under (or
// when no fingerprint is recorded yet, which is the state of every browser that holds data from before a reset).
// Returns how many entries were removed. A browser that blocks site data has nothing to drop.
export function dropStaleNetworkCaches(
  network: ZsatNetwork,
  storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'> | undefined = globalThis.localStorage,
): number {
  if (!storage) return 0;
  try {
    const current = networkFingerprint(network);
    if (storage.getItem(fingerprintStorageKey(network)) === current) return 0;
    const stale: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key !== null && isNetworkCacheKey(key, network)) stale.push(key);
    }
    for (const key of stale) storage.removeItem(key);
    storage.setItem(fingerprintStorageKey(network), current);
    return stale.length;
  } catch {
    return 0;
  }
}
