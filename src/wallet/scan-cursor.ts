// The wallet's scan cursor (nodes mode): everything a read has learned, with the block height of each record so a
// reorg can be rolled back to its fork. Kept only in memory, per network and wallet identity.
import type { NoteScanBlock } from '../api/node-client';
import { NodeApiError } from '../api/node-client-errors';
import type { WalletBrowser } from './wallet-browser-loader';
import { loadWalletBrowser } from './wallet-browser-loader';
type KnownListing = NonNullable<Parameters<
  typeof import('zerosats-validator/market-settlement-browser')['scanNotesForViewKeys']
>[0]['knownListings']>[number];

// The validator's note tree can undo up to 32 blocks (its rollback floor); hashes are kept for the same window.
export const REORG_WINDOW_BLOCKS = 32;
export const CURSOR_STORAGE_PREFIX = 'zsat:scan-cursor';
// Version 3 added rollback heights and note-tree history; version 4 added spendKeyIndex; version 5 stores the latest
// unrecognized commitment count; version 6 adds sales of the wallet's own lots and listing heights; version 7 adds
// scanAcc (scan-acc-window.ts).
// Older cursors are discarded and rescanned, not migrated.
export const CURSOR_VERSION = 7;
// Reduce retained key material in memory. This filter is not a persistence privacy boundary.
const SECRET_FIELDS = new Set([
  'spendSecret',
  'buyerSpendSecret',
  'secretHex',
  'viewSecretHex',
  'seedHex',
]);

// height: the block that added the note; spentHeight: the block whose nullifier spent it.
export type ScannedNote = Record<string, unknown> & {
  commitment: string;
  spent: boolean | 'unknown';
  // Public buyer key index from a recognized CLAIM or BUY note; no spend secret is stored.
  buyerKeyIndex?: string;
  // Carried from a recognized note to later change notes with the same ownerPk.
  spendKeyIndex?: string;
  refund?: boolean;
  // Type of the public newCommitments record that added the note (TRANSFER, LIST, ...), when the node sent one.
  commitmentType?: string;
  height?: number;
  spentHeight?: number;
};

export function carrySpendKeyIndexes(notes: readonly ScannedNote[]): ScannedNote[] {
  const indexByOwner = new Map<string, string>();
  const ambiguousOwners = new Set<string>();
  for (const note of notes) {
    const ownerPk = typeof note.ownerPk === 'string' ? note.ownerPk : null;
    if (ownerPk === null) continue;
    const keyIndex = parseBuyerKeyIndex(note.spendKeyIndex) ?? parseBuyerKeyIndex(note.buyerKeyIndex);
    if (keyIndex === null || ambiguousOwners.has(ownerPk)) continue;
    const previousIndex = indexByOwner.get(ownerPk);
    if (previousIndex !== undefined && previousIndex !== keyIndex) {
      indexByOwner.delete(ownerPk);
      ambiguousOwners.add(ownerPk);
      continue;
    }
    indexByOwner.set(ownerPk, keyIndex);
  }
  return notes.map((note) => {
    if (typeof note.ownerPk !== 'string') return note;
    const existingIndex = parseBuyerKeyIndex(note.spendKeyIndex);
    if (existingIndex !== null) {
      return existingIndex === note.spendKeyIndex ? note : { ...note, spendKeyIndex: existingIndex };
    }
    if (ambiguousOwners.has(note.ownerPk)) return note;
    const keyIndex = indexByOwner.get(note.ownerPk);
    return keyIndex === undefined ? note : { ...note, spendKeyIndex: keyIndex };
  });
}

function parseBuyerKeyIndex(value: unknown): string | null {
  if (typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value)) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  return null;
}
export type PendingEntitlement = Record<string, unknown> & { entitlementIds: readonly string[] };
// A lot of one of this wallet's own listings bought by someone: a public BUY record (scan-sales.ts).
export type ScannedSale = { listingTxid: string; lotIndex: number; txid: string; height: number; valueAtomic: string };
export type TrackedEntitlement = PendingEntitlement & { height: number };

export type ScanCursor = {
  version: number;
  nextHeight: number;
  // noteRoot: the local note tree's root after that block (absent in a cursor written before it was kept); scanAcc:
  // the scan accumulator after it, when known (scan-acc-window.ts).
  recentBlocks: { height: number; hash: string; noteRoot?: string; scanAcc?: string }[];
  // The scan accumulator after the cursor's last block; absent when not known.
  scanAcc?: string;
  // The node this cursor was scanned from: the next scan keeps to it while it agrees (node-wallet-balance.ts).
  source?: string;
  // Whether another node confirmed the root of the cursor's last block. A cursor not confirmed is dropped when its
  // source leaves the agreeing nodes, instead of being continued from another node (Fable review 2026-11-29 M-B).
  rootConfirmed?: boolean;
  notes: ScannedNote[];
  // Every entitlement of this wallet with the height of its MINT; pending ones are those not in claims.
  entitlements: TrackedEntitlement[];
  claims: { id: string; height: number }[];
  // The wallet's own LIST records; `height` is the LIST block when the scan saw its payload.
  listings: Record<string, unknown>[];
  sales: ScannedSale[];
  nextMintKeyIndex: number;
  unrecognizedCommitmentCount: number;
  // exportWalletNoteTree of the local note tree (validator 08w ②), with witnesses for the wallet's own notes.
  noteTree: ReturnType<WalletBrowser['exportWalletNoteTree']> | null;
};

// A note's amount in atomic units; scanner records name it valueAtomic, older records value.
export function noteValue(note: Record<string, unknown>): bigint {
  return BigInt(String(note.valueAtomic ?? note.value ?? '0'));
}

export function withoutSecrets<T extends Record<string, unknown>>(entry: T): T {
  return Object.fromEntries(Object.entries(entry).filter(([key]) => !SECRET_FIELDS.has(key))) as T;
}

export function emptyScanCursor(): ScanCursor {
  return {
    version: CURSOR_VERSION,
    nextHeight: 0,
    recentBlocks: [],
    notes: [],
    entitlements: [],
    claims: [],
    listings: [],
    sales: [],
    nextMintKeyIndex: 0,
    unrecognizedCommitmentCount: 0,
    noteTree: null,
  };
}

// AGENTS.md §7: notes, ownership links and tree witnesses must not be persisted in plaintext.
// Keep the entire cursor in memory for both balance reads and transaction construction. A reload rescans genesis.
const memoryCursors = new Map<string, ScanCursor>();
let legacyCursorCleanupComplete = false;

function discardLegacyStoredCursors(): void {
  if (legacyCursorCleanupComplete) return;
  try {
    const storage = globalThis.localStorage;
    if (!storage) {
      legacyCursorCleanupComplete = true;
      return;
    }
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key?.startsWith(`${CURSOR_STORAGE_PREFIX}:`)) storage.removeItem(key);
    }
    legacyCursorCleanupComplete = true;
  } catch (error) {
    // A browser that denies storage access still supports a complete in-memory wallet session.
    if (error instanceof DOMException && error.name === 'SecurityError') {
      legacyCursorCleanupComplete = true;
      return;
    }
    throw Object.assign(new Error('unable to clear legacy wallet scan data'), { code: 'SCAN_CACHE_CLEAR_FAILED' });
  }
}

export function readCursor(storageKey: string): ScanCursor {
  discardLegacyStoredCursors();
  const cursor = memoryCursors.get(storageKey) ?? emptyScanCursor();
  const copy = structuredClone(cursor);
  copy.listings = knownListingsOf(copy);
  return copy;
}

export function knownListingsOf(cursor: ScanCursor): KnownListing[] {
  // Validator KnownListing requires a transaction id; discard cursors written before that field was required.
  return cursor.listings.filter((listing): listing is KnownListing =>
    typeof listing.listingTxid === 'string' && /^[0-9a-f]{64}$/i.test(listing.listingTxid));
}

export function writeCursor(storageKey: string, cursor: ScanCursor): void {
  discardLegacyStoredCursors();
  memoryCursors.set(storageKey, cursor);
}

// The highest recorded block the node still has with the same hash: the fork point. null when none of the window
// matches (a reorg deeper than the window); recentBlocks' top height when nothing changed. Fable review 13, M-1: at
// that block the node must also give the noteRoot and scanAcc the cursor recorded (where both sides have one); the
// same block with other contents is no reorg but the node contradicting the cursor, refused as its tree not adding
// up (NOTE_TREE_ROOT_MISMATCH, SCAN_ACC_MISMATCH), so the cursor is neither continued nor rolled back from it.
export function forkHeight(cursor: ScanCursor, blocks: readonly NoteScanBlock[]): number | null {
  const served = new Map(blocks.map((block) => [block.height, block]));
  const recorded = [...cursor.recentBlocks].sort((left, right) => right.height - left.height);
  const differs = (left?: string, right?: string) => left !== undefined && right !== undefined && left !== right;
  for (const block of recorded) {
    const node = served.get(block.height);
    if (node?.hash !== block.hash) continue;
    if (differs(block.noteRoot, node.noteRoot)) {
      throw new NodeApiError('NOTE_TREE_ROOT_MISMATCH', `the node's noteRoot at ${block.height} differs from the scan`);
    }
    if (differs(block.scanAcc, node.scanAcc)) {
      throw new NodeApiError('SCAN_ACC_MISMATCH', `the node's scanAcc at ${block.height} differs from the scan`);
    }
    return block.height;
  }
  return recorded.length === 0 ? cursor.nextHeight - 1 : null;
}

export function pendingEntitlementsOf(cursor: ScanCursor): PendingEntitlement[] {
  const claimed = new Set(cursor.claims.map((claim) => claim.id));
  return cursor.entitlements
    .filter((entry) => !entry.entitlementIds.some((id) => claimed.has(String(id))))
    .map(({ height: _height, ...entry }) => entry);
}

// Undoes everything recorded above `height`. A listing record is the decoded LIST payload, which a reorg cannot change;
// it is kept when its LIST block is at or below the fork. One without a known height (seeded from a REFUND) is dropped
// and found again by the scanner.
export async function rollBack(cursor: ScanCursor, height: number): Promise<ScanCursor> {
  const walletBrowser = await loadWalletBrowser();
  const saved = walletBrowser.createWalletNoteTree(cursor.noteTree as never);
  const tree = walletBrowser.rollbackWalletNoteTree(saved, height);
  const entitlements = cursor.entitlements.filter((entry) => entry.height <= height);
  const mintKeyIndexes = entitlements.map((entry) => Number(entry.mintKeyIndex)).filter(Number.isSafeInteger);
  return {
    ...cursor,
    nextHeight: height + 1,
    recentBlocks: cursor.recentBlocks.filter((block) => block.height <= height),
    scanAcc: cursor.recentBlocks.find((block) => block.height === height)?.scanAcc,
    notes: cursor.notes
      .filter((note) => (note.height ?? 0) <= height)
      .map((note) => ((note.spentHeight ?? 0) > height
        ? { ...note, spent: false, spentHeight: undefined }
        : note)),
    entitlements,
    claims: cursor.claims.filter((claim) => claim.height <= height),
    listings: cursor.listings.filter((listing) => typeof listing.height === 'number' && listing.height <= height),
    sales: cursor.sales.filter((sale) => sale.height <= height),
    nextMintKeyIndex: mintKeyIndexes.length === 0 ? 0 : Math.max(...mintKeyIndexes) + 1,
    unrecognizedCommitmentCount: 0,
    noteTree: walletBrowser.exportWalletNoteTree(tree),
  };
}

// Block heights of the public records in the new blocks, so the cursor can roll each of them back.
export function recordHeights(blocks: readonly NoteScanBlock[]) {
  const leaves = new Map<string, number>();
  const nullifiers = new Map<string, number>();
  const mints = new Map<string, number>();
  const claims = new Map<string, number>();
  const payloads = new Map<string, number>();
  // The public record type (TRANSFER, LIST, ...) of each new commitment; view-key matched notes do not carry it.
  const commitmentTypes = new Map<string, string>();
  for (const block of blocks) {
    for (const record of block.newCommitments ?? []) commitmentTypes.set(record.commitment, record.type);
    for (const payload of block.payloads ?? []) payloads.set(payload.txid, block.height);
    for (const leaf of block.leaves) leaves.set(leaf, block.height);
    for (const nullifier of block.nullifiers ?? []) nullifiers.set(nullifier, block.height);
    for (const mint of block.mints ?? []) mints.set(mint.txid, block.height);
    for (const claim of block.claims ?? []) {
      for (const id of claim.entitlementIds) claims.set(String(id), block.height);
    }
  }
  return { leaves, nullifiers, mints, claims, payloads, commitmentTypes };
}
