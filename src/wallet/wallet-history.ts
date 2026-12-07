// The wallet's trade and transfer history (nodes mode), derived only from what the local scan cursor already holds:
// the wallet's own notes, its own LIST records and the public sales of its lots. Newest first.
import { noteValue, type ScanCursor, type ScannedNote, type ScannedSale } from './scan-cursor';

export type WalletHistoryKind = 'claim' | 'buy' | 'sell' | 'cancel' | 'list' | 'transfer-in' | 'transfer-out';
export type WalletHistoryStatus = 'confirmed' | 'pending';

export type WalletHistoryEntry = {
  kind: WalletHistoryKind;
  txid: string;
  // The confirming block; null for a pending entry, or a listing whose LIST block the scan did not see.
  height: number | null;
  lotCount?: number;
  amountAtomic: bigint;
  unitPriceSats?: bigint;
  // Total lot price in sats, when the listing committed to it.
  sats?: bigint;
  status: WalletHistoryStatus;
};

// A transaction this page sent that is not yet in the scanned chain.
export type PendingHistoryEntry = Omit<WalletHistoryEntry, 'height' | 'status'>;

type HistoryCursor = Pick<ScanCursor, 'notes' | 'listings' | 'sales'>;
type ConfirmedEntry = Omit<WalletHistoryEntry, 'status'>;

const BUY_NOTE_KIND = 'BUY';
const CLAIM_NOTE_KIND = 'CLAIM';
const TRANSFER_NOTE_KIND = 'TRANSFER';

// The scanner names market and CLAIM notes with `kind`; a view-key matched note has only the public record type.
function noteTypeOf(note: ScannedNote): string | undefined {
  if (typeof note.kind === 'string') return note.kind;
  return note.commitmentType;
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return groups;
}

function sumNotes(notes: readonly ScannedNote[]): bigint {
  return notes.reduce((total, note) => total + noteValue(note), 0n);
}

// A non-negative integer from a decoded payload field (a number) or a node string; anything else is unknown.
function satsValue(value: unknown): bigint | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  if (typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value)) return BigInt(value);
  if (typeof value === 'bigint' && value >= 0n) return value;
  return undefined;
}

// The one price shared by every value, or undefined when any is unknown or they differ.
function commonValue(values: readonly (bigint | undefined)[]): bigint | undefined {
  const first = values[0];
  if (first === undefined) return undefined;
  return values.every((value) => value === first) ? first : undefined;
}

function sumKnown(values: readonly (bigint | undefined)[]): bigint | undefined {
  if (values.length === 0 || values.some((value) => value === undefined)) return undefined;
  return values.reduce<bigint>((total, value) => total + (value ?? 0n), 0n);
}

function lotField(listing: Record<string, unknown> | undefined, field: string, lotIndex: number) {
  const values = listing?.[field];
  return Array.isArray(values) ? satsValue(values[lotIndex]) : undefined;
}

function noteGroupEntries(notes: readonly ScannedNote[], kind: WalletHistoryKind, withLots: boolean) {
  return [...groupBy(notes, (note) => String(note.txid ?? '')).entries()]
    .filter(([txid]) => txid !== '')
    .map(([txid, group]): ConfirmedEntry => ({
      kind,
      txid,
      height: group[0].height ?? null,
      ...(withLots ? { lotCount: group.length } : {}),
      amountAtomic: sumNotes(group),
    }));
}

function buyEntries(notes: readonly ScannedNote[]): ConfirmedEntry[] {
  const buyNotes = notes.filter((note) => noteTypeOf(note) === BUY_NOTE_KIND && note.refund !== true);
  return noteGroupEntries(buyNotes, 'buy', true).map((entry) => {
    // Validator BUY notes will carry unitPriceSats; until then the price is unknown.
    const prices = buyNotes.filter((note) => note.txid === entry.txid).map((note) => satsValue(note.unitPriceSats));
    const unitPriceSats = commonValue(prices);
    return unitPriceSats === undefined ? entry : { ...entry, unitPriceSats };
  });
}

function sellEntries(sales: readonly ScannedSale[], listings: readonly Record<string, unknown>[]): ConfirmedEntry[] {
  const listingByTxid = new Map(listings.map((listing) => [String(listing.listingTxid), listing]));
  return [...groupBy(sales, (sale) => sale.txid).entries()].map(([txid, group]) => {
    const lots = group.map((sale) => listingByTxid.get(sale.listingTxid));
    const unitPriceSats = commonValue(group.map((sale, index) =>
      lotField(lots[index], 'unitPriceSats', sale.lotIndex)));
    const sats = sumKnown(group.map((sale, index) => lotField(lots[index], 'lotGrossPricesSats', sale.lotIndex)));
    return {
      kind: 'sell',
      txid,
      height: group[0].height,
      lotCount: group.length,
      amountAtomic: group.reduce((total, sale) => total + BigInt(sale.valueAtomic), 0n),
      ...(unitPriceSats === undefined ? {} : { unitPriceSats }),
      ...(sats === undefined ? {} : { sats }),
    };
  });
}

function listEntries(listings: readonly Record<string, unknown>[]): ConfirmedEntry[] {
  return listings.flatMap((listing): ConfirmedEntry[] => {
    const shares = Array.isArray(listing.shareTableAtomic) ? listing.shareTableAtomic.map(satsValue) : [];
    if (typeof listing.listingTxid !== 'string' || shares.length === 0) return [];
    const lotIndexes = shares.map((_share, index) => index);
    const unitPriceSats = commonValue(lotIndexes.map((index) => lotField(listing, 'unitPriceSats', index)));
    const sats = sumKnown(lotIndexes.map((index) => lotField(listing, 'lotGrossPricesSats', index)));
    const amountAtomic = sumKnown(shares);
    if (amountAtomic === undefined) return [];
    return [{
      kind: 'list',
      txid: listing.listingTxid,
      height: typeof listing.height === 'number' ? listing.height : null,
      lotCount: shares.length,
      amountAtomic,
      ...(unitPriceSats === undefined ? {} : { unitPriceSats }),
      ...(sats === undefined ? {} : { sats }),
    }];
  });
}

// A transfer out is known from its change note only: the amount sent is what this wallet spent in that block minus
// the change. A transfer that returned no change cannot be told apart from other spends and is not shown. A block in
// which another of the wallet's transactions also returned change is ambiguous and is not shown either. A spend in the
// same block that returned no change (for example an exact-amount LIST) cannot be detected and is counted as sent.
function transferOutEntries(notes: readonly ScannedNote[]): ConfirmedEntry[] {
  const changeNotes = notes.filter((note) => note.change === true && note.refund !== true);
  const changeNotesByHeight = groupBy(changeNotes, (note) => String(note.height ?? ''));
  const transferChange = changeNotes.filter((note) => noteTypeOf(note) === TRANSFER_NOTE_KIND);
  return noteGroupEntries(transferChange, 'transfer-out', false).flatMap((entry): ConfirmedEntry[] => {
    if (entry.height === null) return [];
    const txidsAtHeight = new Set((changeNotesByHeight.get(String(entry.height)) ?? []).map((note) => note.txid));
    if (txidsAtHeight.size !== 1) return [];
    const spentAtomic = sumNotes(notes.filter((note) => note.spent === true && note.spentHeight === entry.height));
    const sentAtomic = spentAtomic - entry.amountAtomic;
    return sentAtomic > 0n ? [{ ...entry, amountAtomic: sentAtomic }] : [];
  });
}

function compareNewestFirst(left: ConfirmedEntry, right: ConfirmedEntry): number {
  const leftHeight = left.height ?? -1;
  const rightHeight = right.height ?? -1;
  if (leftHeight !== rightHeight) return rightHeight - leftHeight;
  if (left.txid !== right.txid) return left.txid < right.txid ? -1 : 1;
  return left.kind < right.kind ? -1 : 1;
}

export function deriveWalletHistory(
  cursor: HistoryCursor,
  pending: readonly PendingHistoryEntry[] = [],
): WalletHistoryEntry[] {
  const notes = cursor.notes;
  const transferInNotes = notes.filter((note) => noteTypeOf(note) === TRANSFER_NOTE_KIND
    && note.change !== true && note.refund !== true);
  const confirmed = [
    ...noteGroupEntries(notes.filter((note) => noteTypeOf(note) === CLAIM_NOTE_KIND), 'claim', false),
    ...buyEntries(notes),
    ...sellEntries(cursor.sales, cursor.listings),
    ...noteGroupEntries(notes.filter((note) => note.refund === true), 'cancel', true),
    ...listEntries(cursor.listings),
    ...noteGroupEntries(transferInNotes, 'transfer-in', false),
    ...transferOutEntries(notes),
  ].sort(compareNewestFirst);
  const confirmedTxids = new Set(confirmed.map((entry) => entry.txid));
  const pendingEntries = pending
    .filter((entry) => !confirmedTxids.has(entry.txid))
    .map((entry): WalletHistoryEntry => ({ ...entry, height: null, status: 'pending' }));
  return [...pendingEntries, ...confirmed.map((entry): WalletHistoryEntry => ({ ...entry, status: 'confirmed' }))];
}
