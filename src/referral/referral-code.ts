import { ADDRESS_ERROR_CODES, bitcoinAddressToScriptHex, decodeReferralCode, deriveReferralViewPk,
  decodeZsatAddress, encodeReferralCode } from 'zerosats-validator/consensus/browser';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { BITCOIN_CHAIN } from '../node/network-kind';
import { BTC_10PCT, networkMintReferralMode } from '../mint/referral-mode';
import { findReferrerRecord, type ReferrerTable } from './referrer-record';

export type ReferralCodeError = 'payment-address' | 'invalid';

export function validateReferralCode(codeInput: string, network: ZsatNetwork): ReferralCodeError | null {
  const code = codeInput.trim();
  if (!code) return null;
  try {
    decodeReferralCode(code, network);
    return null;
  } catch (error) {
    if ((error as { code?: string }).code === ADDRESS_ERROR_CODES.IS_PAYMENT_ADDRESS) return 'payment-address';
    for (const addressNetwork of Object.keys(BITCOIN_CHAIN) as ZsatNetwork[]) {
      if (isZsatAddress(code, addressNetwork) || isBitcoinAddress(code, addressNetwork)) return 'payment-address';
    }
    return 'invalid';
  }
}

function isZsatAddress(value: string, network: ZsatNetwork): boolean {
  try {
    decodeZsatAddress(value, network);
    return true;
  } catch {
    return false;
  }
}

function isBitcoinAddress(value: string, network: ZsatNetwork): boolean {
  try {
    bitcoinAddressToScriptHex(value, network);
    return true;
  } catch {
    return false;
  }
}

export function isOwnReferralCode(code: string, ownReferrerOwnerPk: string | null, network: ZsatNetwork): boolean {
  if (!code.trim() || !ownReferrerOwnerPk) return false;
  try {
    const { ownerPk } = decodeReferralCode(code.trim(), network);
    // Best effort only: consensus self-referral checks also include the payment address and script.
    return ownerPk.toLowerCase() === ownReferrerOwnerPk.toLowerCase();
  } catch {
    return false;
  }
}

export function firstMintKeyIndex(entitlements: readonly unknown[]): number | null {
  const mints = entitlements.flatMap((value) => {
    if (!value || typeof value !== 'object') return [];
    const entry = value as { height?: unknown; mintKeyIndex?: unknown };
    if (!Number.isSafeInteger(entry.height) || !Number.isSafeInteger(entry.mintKeyIndex)
      || Number(entry.height) < 0 || Number(entry.mintKeyIndex) < 0) return [];
    return [{ height: Number(entry.height), keyIndex: Number(entry.mintKeyIndex) }];
  });
  mints.sort((left, right) => left.height - right.height || left.keyIndex - right.keyIndex);
  return mints[0]?.keyIndex ?? null;
}

type MintKey = { buyerPk: string };

type OwnReferralInput = {
  network: ZsatNetwork;
  seedHex: string;
  viewPk: string;
  nextMintKeyIndex: number;
  scanGapLimit: number;
  entitlements?: readonly unknown[];
  referrers: ReferrerTable;
  deriveMintKey: (input: { seedHex: string; keyIndex: number }) => Promise<MintKey>;
  notes?: readonly Record<string, unknown>[];
  deriveBuyKey?: (input: { seedHex: string; keyIndex: string }) => Promise<MintKey>;
};

export type OwnReferralIdentity = { code: string; ownerPk: string; keyIndex: number } |
  { code: string; ownerPk: string; keyIndex: string; keySource: 'buy' };

// The viewing key inside a referral code. Where a referral is paid in bitcoin nothing is encrypted to it, and each code
// has its own, so a public code cannot be matched to the wallet's address. Where it is a ZSAT note (signet, regtest)
// the note is encrypted to it, so the code carries the wallet's own viewing key.
function codeViewPk(input: OwnReferralInput, keySource: 'mint' | 'buy', keyIndex: number | string): string {
  return networkMintReferralMode(input.network) === BTC_10PCT
    ? deriveReferralViewPk({ seedHex: input.seedHex, keySource, keyIndex })
    : input.viewPk;
}

// Every eligible identity of the wallet, earliest qualified first: a MINT key by the height of its first MINT (from the
// scanned entitlements), a BUY key by the height of its BUY note. BUY notes are read from the whole scan history,
// spent ones included (the cursor keeps them), so a BUY identity stays after its note is listed or spent. Identities
// at the same height, or with no known height (last), keep MINT key index order, then scanned note order.
export async function selectOwnReferralIdentities(input: OwnReferralInput): Promise<OwnReferralIdentity[]> {
  if (!Number.isSafeInteger(input.nextMintKeyIndex) || input.nextMintKeyIndex < 0) {
    throw new RangeError('invalid next MINT key index');
  }
  if (!Number.isSafeInteger(input.scanGapLimit) || input.scanGapLimit < 1) {
    throw new RangeError('invalid MINT scan gap limit');
  }
  const limit = Math.min(input.nextMintKeyIndex, input.scanGapLimit);
  const mintHeights = firstMintHeights(input.entitlements ?? []);
  const found: { identity: OwnReferralIdentity; height: number | null }[] = [];
  for (let keyIndex = 0; keyIndex < limit; keyIndex += 1) {
    const key = await input.deriveMintKey({ seedHex: input.seedHex, keyIndex });
    if (findReferrerRecord(input.referrers, key.buyerPk)?.eligible !== true) continue;
    const code = encodeReferralCode({ network: input.network, ownerPk: key.buyerPk,
      viewPk: codeViewPk(input, 'mint', keyIndex) });
    found.push({ identity: { code, ownerPk: key.buyerPk, keyIndex }, height: mintHeights.get(keyIndex) ?? null });
  }
  const buyHeights = firstNoteHeights(input.notes ?? []);
  const seenOwners = new Set(found.map(({ identity }) => identity.ownerPk));
  const seenIndexes = new Set<string>();
  for (const note of input.notes ?? []) {
    if (!input.deriveBuyKey || typeof note.ownerPk !== 'string') continue;
    const keyIndex = note.spendKeyIndex ?? note.buyerKeyIndex;
    if (typeof keyIndex !== 'string' || !/^(0|[1-9][0-9]*)$/.test(keyIndex)
      || keyIndex.length > 20 || BigInt(keyIndex) > 18446744073709551615n || seenIndexes.has(keyIndex)) continue;
    if (seenOwners.has(note.ownerPk) || findReferrerRecord(input.referrers, note.ownerPk)?.eligible !== true) continue;
    const key = await input.deriveBuyKey({ seedHex: input.seedHex, keyIndex });
    if (String(key.buyerPk) !== note.ownerPk) continue;
    seenIndexes.add(keyIndex);
    seenOwners.add(key.buyerPk);
    const code = encodeReferralCode({ network: input.network, ownerPk: key.buyerPk,
      viewPk: codeViewPk(input, 'buy', keyIndex) });
    found.push({
      identity: { code, ownerPk: key.buyerPk, keyIndex, keySource: 'buy' },
      height: buyHeights.get(note.ownerPk) ?? null,
    });
  }
  const unknownLast = (height: number | null) => height ?? Number.MAX_SAFE_INTEGER;
  return found.sort((left, right) => unknownLast(left.height) - unknownLast(right.height))
    .map(({ identity }) => identity);
}

// The wallet's main referral code, the one rule every page uses: the identity this device pinned
// once it was shown or registered; else the earliest qualified identity with a payout address; else the earliest
// qualified one. `identities` must be in selectOwnReferralIdentities order.
export function selectMainReferralIdentity<T extends OwnReferralIdentity>(
  identities: readonly T[],
  options: { pinnedOwnerPk: string | null; hasPayoutAddress: (identity: T) => boolean },
): T | null {
  return identities.find((identity) => identity.ownerPk === options.pinnedOwnerPk)
    ?? identities.find(options.hasPayoutAddress)
    ?? identities[0]
    ?? null;
}

function firstMintHeights(entitlements: readonly unknown[]): Map<number, number> {
  const heights = new Map<number, number>();
  for (const value of entitlements) {
    if (!value || typeof value !== 'object') continue;
    const { height, mintKeyIndex } = value as { height?: unknown; mintKeyIndex?: unknown };
    if (!isHeight(height) || !isHeight(mintKeyIndex)) continue;
    const known = heights.get(mintKeyIndex);
    if (known === undefined || height < known) heights.set(mintKeyIndex, height);
  }
  return heights;
}

// The height of each owner's earliest scanned note: for a BUY key, its BUY (later change notes of that key come after).
function firstNoteHeights(notes: readonly Record<string, unknown>[]): Map<string, number> {
  const heights = new Map<string, number>();
  for (const { ownerPk, height } of notes) {
    if (typeof ownerPk !== 'string' || !isHeight(height)) continue;
    const known = heights.get(ownerPk);
    if (known === undefined || height < known) heights.set(ownerPk, height);
  }
  return heights;
}

function isHeight(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function mintReferrerOption(referrerAddress: string): { referrerAddress: string } | Record<string, never> {
  return referrerAddress ? { referrerAddress } : {};
}
