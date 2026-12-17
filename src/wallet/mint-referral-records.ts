// The "btc-10pct" MINTs of this browser that pay a referrer, from just before they are sent until their result is
// known. Two uses: a second MINT that pays another referrer waits for the first, because the one that confirms first
// binds the payer address and the other then buys about 10% less (rules v4 sections 5.4 and 6.2); and a page opened
// after the confirmation can still say that a referral was not established. Stored under a hash of the wallet identity,
// like the MINT key indexes: transaction ids, public referrer keys, amounts and times; no key and no seed.
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import type { MintShortfall } from '../api/types';
import { walletStorageKey } from './view-key-indexes';

const STORAGE_PREFIX = 'zsat:mint-referrals';
// As for the key indexes: Bitcoin Core drops a transaction that has not confirmed after two weeks.
const RECORD_MS = 14 * 24 * 60 * 60 * 1_000;
const MAX_STORED = 64;

export type MintReferralRecord = {
  id: string;
  // Null until the node took the transactions, and for a MINT that may have been sent.
  txid: string | null;
  referrerPk: string;
  expectedAtomic: string;
  until: number;
  // Set once the MINT confirmed without its referral; kept until the user closes the notice.
  shortfall?: MintShortfall;
};
export type MintReferralWallet = { network: ZsatNetwork; ownerPk: string };

// Told on the window when a MINT's shortfall is found or its notice is closed: the notice can be on screen twice.
export const MINT_SHORTFALL_EVENT = 'zsat:mint-shortfall';

// What could not be stored (storage blocked or full), kept for as long as this page lives.
const memoryRecords = new Map<string, MintReferralRecord[]>();
const DECIMAL = /^(0|[1-9][0-9]*)$/;
const isDecimal = (value: unknown): value is string => typeof value === 'string' && DECIMAL.test(value);

function isShortfall(value: unknown): value is MintShortfall {
  const { allocatedAtomic, expectedAtomic, reason } = (value ?? {}) as Partial<MintShortfall>;
  return isDecimal(allocatedAtomic) && isDecimal(expectedAtomic) && (reason === null || typeof reason === 'string');
}

function isRecord(value: unknown, nowMs: number): value is MintReferralRecord {
  const { id, txid, referrerPk, expectedAtomic, until, shortfall } = (value ?? {}) as Partial<MintReferralRecord>;
  return typeof id === 'string' && (txid === null || (typeof txid === 'string' && /^[0-9a-f]{64}$/.test(txid)))
    && isDecimal(referrerPk) && isDecimal(expectedAtomic) && Number.isSafeInteger(until)
    && (until as number) > nowMs && (until as number) <= nowMs + RECORD_MS
    && (shortfall === undefined || isShortfall(shortfall));
}

const storageKeyOf = (wallet: MintReferralWallet) =>
  walletStorageKey(STORAGE_PREFIX, wallet.network, { ownerPk: wallet.ownerPk });

function readStored(storageKey: string, nowMs: number): MintReferralRecord[] {
  const held = memoryRecords.get(storageKey);
  let value: unknown = held;
  if (held === undefined) {
    try {
      value = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? 'null');
    } catch {
      value = null;
    }
  }
  return Array.isArray(value) ? value.filter((entry) => isRecord(entry, nowMs)) : [];
}

function writeStored(storageKey: string, records: MintReferralRecord[]): void {
  memoryRecords.delete(storageKey);
  try {
    globalThis.localStorage.setItem(storageKey, JSON.stringify(records.slice(-MAX_STORED)));
  } catch {
    memoryRecords.set(storageKey, records);
  }
}

export async function readMintReferralRecords(wallet: MintReferralWallet): Promise<MintReferralRecord[]> {
  return readStored(await storageKeyOf(wallet), Date.now());
}

export async function addMintReferralRecord(wallet: MintReferralWallet,
  entry: Pick<MintReferralRecord, 'referrerPk' | 'expectedAtomic'>): Promise<string> {
  const storageKey = await storageKeyOf(wallet);
  const nowMs = Date.now();
  const id = globalThis.crypto.randomUUID();
  writeStored(storageKey, [...readStored(storageKey, nowMs), { id, txid: null, referrerPk: entry.referrerPk,
    expectedAtomic: entry.expectedAtomic, until: nowMs + RECORD_MS }]);
  return id;
}

// change: the fields to set, or null to drop the record.
export async function changeMintReferralRecord(wallet: MintReferralWallet, id: string,
  change: Partial<Pick<MintReferralRecord, 'txid' | 'shortfall'>> | null): Promise<void> {
  const storageKey = await storageKeyOf(wallet);
  writeStored(storageKey, readStored(storageKey, Date.now()).flatMap((entry) =>
    entry.id !== id ? [entry] : change === null ? [] : [{ ...entry, ...change }]));
  if (change === null || change.shortfall) globalThis.window?.dispatchEvent(new Event(MINT_SHORTFALL_EVENT));
}

// Whether a MINT that pays referrerPk must wait: another MINT of this wallet pays a different referrer and its result
// is not known. One paying the same referrer is no risk, whichever confirms first.
export function otherReferrerInFlight(records: readonly MintReferralRecord[], referrerPk: string): boolean {
  return records.some((entry) => entry.shortfall === undefined && BigInt(entry.referrerPk) !== BigInt(referrerPk));
}
