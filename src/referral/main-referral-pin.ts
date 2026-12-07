// The main referral code this device has shown or registered for a wallet stays its main code, whatever identity of
// the wallet qualifies or registers later (CTO 2026-11-21). Stored like the pending-spend marks
// (pending-spend-store.ts): one HMAC-SHA-256 tag of the identity's owner key under a key derived from the wallet seed,
// so the stored value names no key and cannot be matched to chain data without the seed (AGENTS.md §7). Without it
// (site data cleared, another device) selectMainReferralIdentity falls back to the earliest qualified registered one.
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { walletStorageKey } from '../wallet/view-key-indexes';

const STORAGE_PREFIX = 'zsat:main-referral';
const TAG_KEY_DOMAIN = 'zsat:main-referral:v1:';

export type MainReferralWallet = { network: ZsatNetwork; ownerPk: string; seedHex: string };
export type MainReferralPin = {
  // The owner key among the wallet's identities that the stored tag names, or null.
  pinnedOwnerPk: string | null;
  // Whether a tag is stored at all. A stored tag that names none of the identities read now is kept, not replaced:
  // the pinned identity may only be missing from an incomplete read.
  stored: boolean;
  pin: (ownerPk: string) => Promise<void>;
};

export async function readMainReferralPin(
  wallet: MainReferralWallet,
  ownerPks: readonly string[],
): Promise<MainReferralPin> {
  const storageKey = await walletStorageKey(STORAGE_PREFIX, wallet.network, { ownerPk: wallet.ownerPk });
  const tagOf = await ownerTagger(wallet.seedHex);
  const storedTag = readStoredTag(storageKey);
  let pinnedOwnerPk: string | null = null;
  for (const ownerPk of storedTag === null ? [] : ownerPks) {
    if (await tagOf(ownerPk) === storedTag) {
      pinnedOwnerPk = ownerPk;
      break;
    }
  }
  return {
    pinnedOwnerPk,
    stored: storedTag !== null,
    pin: async (ownerPk) => writeStoredTag(storageKey, await tagOf(ownerPk)),
  };
}

async function ownerTagger(seedHex: string): Promise<(ownerPk: string) => Promise<string>> {
  const subtle = globalThis.crypto.subtle;
  const encoder = new TextEncoder();
  const keyBytes = await subtle.digest('SHA-256', encoder.encode(`${TAG_KEY_DOMAIN}${seedHex}`));
  const key = await subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return async (ownerPk) => [...new Uint8Array(await subtle.sign('HMAC', key, encoder.encode(ownerPk)))]
    .map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function readStoredTag(storageKey: string): string | null {
  try {
    const value = globalThis.localStorage?.getItem(storageKey) ?? null;
    return value !== null && /^[0-9a-f]{64}$/.test(value) ? value : null;
  } catch {
    // Storage unavailable: the fallback rule still gives the same main code on every read.
    return null;
  }
}

function writeStoredTag(storageKey: string, tag: string): void {
  try {
    globalThis.localStorage?.setItem(storageKey, tag);
  } catch {
    // Storage unavailable or full: the main code then follows the fallback rule.
  }
}
