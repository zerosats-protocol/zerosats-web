// Nodes mode: the wallet reads /notes/scan pages and recognizes its own notes, pending MINT entitlements and listings
// locally with scanNotesForViewKeys. Nullifiers are matched here from each block's public list; the wallet never asks
// a node about a single note (/nullifiers/:nf). Seeds, view keys and spend secrets stay in memory.
//
// A scan cursor per network and wallet identity keeps the merged results, so each read scans only new blocks. The
// last REORG_WINDOW_BLOCKS block hashes are compared on every read. On a reorg the cursor rolls back to the fork:
// the note tree with rollbackWalletNoteTree, and every note, spend, entitlement and claim recorded above the fork.
// A reorg deeper than the window (or than the tree can undo, NOTE_TREE_ROLLBACK_UNAVAILABLE) rescans from scratch.
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import type { NoteScanBlock, NotesScanView } from '../api/node-client';
import { nextScanPageLimit, readScanPage, type ScanPageSource } from '../api/node-scan-pages';
import { walletStorageKey } from './view-key-indexes';
import { scanWithViewKeyGap } from './view-key-scanner';
import {
  CURSOR_STORAGE_PREFIX, CURSOR_VERSION, REORG_WINDOW_BLOCKS, emptyScanCursor, forkHeight, noteValue,
  pendingEntitlementsOf, readCursor, recordHeights, rollBack, withoutSecrets, carrySpendKeyIndexes, writeCursor,
  type PendingEntitlement, type ScanCursor, type ScannedNote,
} from './scan-cursor';
import { forgetRejectedLocalListings } from './local-listings';
import { ownListings } from './own-listings';
import { availabilityChecks, isAvailableNote, type AvailabilityChecks } from './available-notes';
import { collectSales } from './scan-sales';
import { scanAccWindow } from './scan-acc-window';
import { committedScanInput } from './committed-scan-input';
import { loadWalletBrowser } from './wallet-browser-loader';
import { validateUnrecognizedCommitmentCount } from './unrecognized-commitment-warning';
import { pendingVoucherCountOf } from './pending-voucher-count';
import { recoverBuyerSpendKeys } from './recover-buyer-spend-keys';
import { attachBuySpendKeyIndexes } from './buy-note-spend-index';
import { withLateMints } from './late-mint-entitlements';
import { deduplicateSpendKeys, deriveMintSpendKeys } from './mint-spend-keys';
import { deriveVoucherSpendKeys } from './voucher-spend-keys';
import { refundSpendKeys } from './refund-identities';
import { scanWithVoucherGap } from './voucher-key-scanner';
const MAX_SCAN_PAGES = 100_000;
export type NodeWallet = {
  seedHex: string;
  ownerPk: string;
  spendSecret: string;
  viewSecretHex: string;
  // The identity's view public key; with it a seed refund identity's public key is computed (refund-identities.ts).
  viewPk: string;
  zsatAddress?: string;
};

export type NodeWalletBalance = {
  availableAtomic: bigint;
  // The notes availableAtomic adds up, by commitment: the only notes a spend may select (spendableNotes).
  availableCommitments: string[];
  pendingAtomic: bigint;
  voucherCount: bigint;
  pendingVoucherCount: bigint;
  pendingEntitlements: PendingEntitlement[];
  // Refund notes not (yet) proven in the note tree; never part of the spendable balance.
  pendingRefundAtomic: bigint;
  // Spendable refund notes that only the single configured node has placed in the note tree.
  singleNodeRefundAtomic: bigint;
  // A second node reported a different root for a refund's tree position.
  refundDisputed: boolean;
  unrecognizedCommitmentCount: number;
  // The other agreeing nodes did not all confirm the root this scan reached (one did not answer, or lags beyond the
  // cursor's window): the balance is one node's alone (node-wallet-balance.ts).
  scanRootUnchecked?: boolean;
};
type ScanSource = ScanPageSource;

export async function readScanBlocks(source: ScanSource, fromHeight: number): Promise<NoteScanBlock[]> {
  const blocks: NoteScanBlock[] = [];
  let nextHeight: number | null = fromHeight;
  let limit: number | undefined;
  for (let page = 0; nextHeight !== null && page < MAX_SCAN_PAGES; page += 1) {
    const requestedHeight: number = nextHeight;
    const answered = await readScanPage(source, requestedHeight, limit);
    const view: NotesScanView = answered.view;
    limit = nextScanPageLimit(answered.limit);
    blocks.push(...view.blocks);
    if (view.nextHeight !== null && view.nextHeight <= requestedHeight) throw new Error('node scan did not advance');
    nextHeight = view.nextHeight;
  }
  return blocks;
}

// Reads from the start of the rollback window; on a reorg rolls back to the fork (or rescans when that is impossible).
async function cursorOnCurrentChain(cursor: ScanCursor, source: ScanSource) {
  const blocks = await readScanBlocks(source, Math.max(0, cursor.nextHeight - REORG_WINDOW_BLOCKS));
  const fork = forkHeight(cursor, blocks);
  if (fork === cursor.nextHeight - 1) return { cursor, blocks };
  if (fork !== null) {
    try {
      return { cursor: await rollBack(cursor, fork), blocks };
    } catch (error) {
      if ((error as { code?: string }).code !== 'NOTE_TREE_ROLLBACK_UNAVAILABLE') throw error;
    }
  }
  return { cursor: emptyScanCursor(), blocks: await readScanBlocks(source, 0) };
}

export async function advanceScanCursor(options: {
  cursor: ScanCursor; wallet: NodeWallet; network: ZsatNetwork; source: ScanSource;
  // Given: what this scan would change outside the cursor (forgetting LISTs that replay rejected) is added here to
  // run once the caller keeps the cursor, instead of at once (Fable review 2026-11-29 L-3).
  deferred?: Array<() => Promise<void>>;
}): Promise<ScanCursor> {
  const { wallet, network, source } = options;
  const current = await cursorOnCurrentChain(options.cursor, source);
  const { cursor, blocks } = current;
  const newBlocks = blocks.filter((block) => block.height >= cursor.nextHeight);
  if (newBlocks.length === 0) return cursor;
  const scanAccs = await scanAccWindow(cursor, newBlocks, network);
  const { applySpentNullifiers, deriveBuyerOneTimeKeyFromSeed, scanNotesForViewKeys } =
    await import('zerosats-validator/market-settlement-browser');
  const { MINT_KEY_SCAN_GAP_LIMIT } = await loadWalletBrowser();
  const previousNotes = carrySpendKeyIndexes(cursor.notes);
  const buyerSpendKeys = await recoverBuyerSpendKeys(
    previousNotes,
    wallet.seedHex,
    deriveBuyerOneTimeKeyFromSeed,
  );
  // Looks past the used keys: a first scan or rescan has no index yet but may meet this wallet's rewards.
  const mintSpendKeys = await deriveMintSpendKeys(wallet.seedHex, cursor.nextMintKeyIndex + MINT_KEY_SCAN_GAP_LIMIT);
  const voucherSpendKeys = await deriveVoucherSpendKeys(wallet.seedHex, network, wallet.ownerPk);
  const baseSpendKeys = [
    { ownerPk: wallet.ownerPk, spendSecret: wallet.spendSecret },
    ...buyerSpendKeys,
    ...mintSpendKeys,
  ];
  const scanInput = {
    // Scan v2, item 9: every block checked against its committed stateRoot (committed-scan-input.ts).
    ...await committedScanInput(cursor, newBlocks, network),
    ownerPk: wallet.ownerPk,
    knownListings: cursor.listings as never,
    seedHex: wallet.seedHex,
    changeOwnerPk: wallet.ownerPk,
    nextMintKeyIndex: cursor.nextMintKeyIndex,
    claimedEntitlementIds: cursor.claims.map((claim) => claim.id),
  };
  const refundWallet = { seed: wallet.seedHex, ownerPk: wallet.ownerPk, viewPk: wallet.viewPk };
  const listingOwnerPks = [wallet.ownerPk];
  const result = await scanWithViewKeyGap(wallet, network, MINT_KEY_SCAN_GAP_LIMIT,
    async ({ keys, changeViewKeyIndexes }) => {
      // Fable review 2026-11-28, M2: by itself the scanner derives refund identities 1-20 only, so a LIST or STAKE
      // made after about twenty transfers left its refund or release unrecognized. It gets those of the range the
      // spends use, for the indexes this window knows as used.
      const refundKeys = await refundSpendKeys(refundWallet, changeViewKeyIndexes);
      listingOwnerPks.push(...refundKeys.map((key) => key.ownerPk));
      const spendKeys = [...baseSpendKeys, ...refundKeys];
      return scanWithVoucherGap(scanNotesForViewKeys, { ...scanInput, viewKeys: keys, changeViewKeyIndexes,
        refundPublicKeys: refundKeys.map((key) => key.ownerPk),
        spendKeys: deduplicateSpendKeys([...spendKeys, ...voucherSpendKeys]) },
      wallet.seedHex, network, wallet.ownerPk, spendKeys, voucherSpendKeys, cursor.notes);
    });
  // Records this wallet could not read stay counted until a rescan from scratch: a later block does not clear them.
  const unrecognizedCommitmentCount = cursor.unrecognizedCommitmentCount
    + validateUnrecognizedCommitmentCount(result.unrecognizedCommitmentCount);
  const heights = recordHeights(newBlocks);
  const lastHeight = newBlocks[newBlocks.length - 1].height;
  const spentNow = applySpentNullifiers(previousNotes, result.spentNullifiers);
  const earlierNotes = spentNow.map((note) => (note.spent === true && note.spentHeight === undefined
    ? { ...note, spentHeight: heights.nullifiers.get(String(note.nullifier)) }
    : note));
  const foundNotes = attachBuySpendKeyIndexes(result.notes.map((note) => ({
    ...note,
    spent: note.spent ?? 'unknown',
    height: heights.leaves.get(note.commitment) ?? lastHeight,
    commitmentType: heights.commitmentTypes.get(note.commitment),
    ...(note.spent === true ? { spentHeight: heights.nullifiers.get(String(note.nullifier)) } : {}),
  })));
  const notes = carrySpendKeyIndexes([...earlierNotes, ...foundNotes]);
  const foundEntitlements = (await withLateMints(result.pendingEntitlements, newBlocks, mintSpendKeys,
    cursor.nextMintKeyIndex, (keyIndex) => scanNotesForViewKeys({ ...scanInput, nextMintKeyIndex: keyIndex,
      viewKeys: [] }))).map((entry) => ({ ...entry, height: heights.mints.get(String(entry.txid)) ?? lastHeight }));
  const knownClaims = new Set(cursor.claims.map((claim) => claim.id));
  const newClaims = (result.claimedEntitlementIds ?? [])
    .filter((id) => !knownClaims.has(String(id)))
    .map((id) => ({ id: String(id), height: heights.claims.get(String(id)) ?? lastHeight }));
  const noteTree = await extendNoteTree(cursor, newBlocks, notes);
  const listings = ownListings(result.listings, listingOwnerPks, notes).map((listing) => withoutSecrets({
    ...listing,
    height: typeof listing.height === 'number' ? listing.height : heights.payloads.get(listing.listingTxid),
  }));
  const ownListingTxids = new Set(listings.map((listing) => listing.listingTxid));
  // A LIST of this wallet that these blocks carry but that did not become a listing was rejected by replay: its
  // "pending" row would otherwise stay in My listings for good (signet 2026-11-20).
  const forgetRejected = () => forgetRejectedLocalListings(network, wallet, heights.payloads, ownListingTxids);
  if (options.deferred) options.deferred.push(forgetRejected);
  else await forgetRejected();
  return {
    version: CURSOR_VERSION,
    nextHeight: lastHeight + 1,
    ...scanAccs,
    notes: notes.map(withoutSecrets),
    entitlements: [...cursor.entitlements, ...foundEntitlements].map(withoutSecrets),
    claims: [...cursor.claims, ...newClaims],
    listings,
    sales: collectSales(newBlocks, ownListingTxids, cursor.sales),
    nextMintKeyIndex: result.nextMintKeyIndex ?? cursor.nextMintKeyIndex,
    unrecognizedCommitmentCount,
    noteTree,
  };
}

export { recoverBuyerSpendKeys };

// Appends the new blocks' leaves to the local note tree, tracking the wallet's unspent notes. Every block's noteRoot
// is checked; on NOTE_TREE_ROOT_MISMATCH the append changes nothing, the cursor is not saved, and the caller stops
// using that node.
async function extendNoteTree(cursor: ScanCursor, newBlocks: readonly NoteScanBlock[], notes: readonly ScannedNote[]) {
  const walletBrowser = await loadWalletBrowser();
  const track = new Set(notes.filter((note) => note.spent !== true).map((note) => note.commitment));
  let tree = walletBrowser.createWalletNoteTree(cursor.noteTree as never);
  for (const block of newBlocks) {
    tree = await walletBrowser.appendWalletNoteTreeBlock(tree, {
      height: block.height,
      firstLeafIndex: block.firstLeafIndex,
      leafCount: block.leafCount,
      leaves: block.leaves,
      noteRoot: block.noteRoot,
    }, { track });
  }
  return walletBrowser.exportWalletNoteTree(tree);
}

function entitlementValue(entry: Record<string, unknown>): bigint {
  return BigInt(String(entry.allocatedAtomic ?? entry.valueAtomic ?? '0'));
}

// The balance of one scan. Available notes follow isAvailableNote (available-notes.ts), the rule every spend uses too;
// availableCommitments lists them, so a spend selects from exactly the notes this balance adds up. A refund not (yet)
// in the local note tree is counted apart, as pending.
export function summarizeScan(
  notes: readonly ScannedNote[],
  pendingEntitlements: readonly PendingEntitlement[],
  checks: AvailabilityChecks,
  unrecognizedCommitmentCount = 0,
): NodeWalletBalance {
  const available = notes.filter((note) => isAvailableNote(note, checks));
  let pendingRefundAtomic = 0n;
  let refundDisputed = false;
  for (const note of notes) {
    const check = note.refund && note.spent === false ? checks.refundChecks.get(note.commitment) : undefined;
    if (!note.refund || note.spent !== false || check?.status === 'verified') continue;
    pendingRefundAtomic += noteValue(note);
    refundDisputed ||= check?.status === 'disputed';
  }
  const singleNodeRefunds = available.filter((note) => {
    const check = note.refund ? checks.refundChecks.get(note.commitment) : undefined;
    return check?.status === 'verified' && check.confirmingNodes === 1;
  });
  const sum = (rows: readonly ScannedNote[], value: (note: ScannedNote) => bigint) =>
    rows.reduce((total, note) => total + value(note), 0n);
  const pendingAtomic = pendingEntitlements.reduce((total, entry) => total + entitlementValue(entry), 0n);
  return {
    availableAtomic: sum(available, noteValue),
    availableCommitments: available.map((note) => note.commitment),
    pendingAtomic,
    voucherCount: sum(available, (note) => BigInt(String(note.credits ?? '0'))),
    pendingVoucherCount: pendingVoucherCountOf(pendingEntitlements),
    pendingEntitlements: [...pendingEntitlements],
    pendingRefundAtomic,
    singleNodeRefundAtomic: sum(singleNodeRefunds, noteValue),
    refundDisputed,
    unrecognizedCommitmentCount,
  };
}

type CursorMarks = Pick<ScanCursor, 'source' | 'rootConfirmed'>;

// One scan of `source` from the wallet's cursor. The advanced cursor is returned, not written: the caller keeps it
// (keep) only once the other nodes have not contradicted its root (node-wallet-balance.ts).
export async function scanNodeWallet(options: {
  wallet: NodeWallet;
  network: ZsatNetwork;
  source: ScanSource;
  // How many nodes agree on the chain state (node-pool.ts), and whether they currently disagree.
  agreeingNodes: number;
  nodesDisagree: boolean;
  fromScratch?: boolean; // from an empty cursor, not the kept one (node-wallet-balance.ts, Fable review 13 M-1)
}): Promise<{ balance: NodeWalletBalance; cursor: ScanCursor; keep: (marks: CursorMarks) => Promise<void> }> {
  const { wallet, network, source, agreeingNodes, nodesDisagree } = options;
  const cursorKey = await walletStorageKey(CURSOR_STORAGE_PREFIX, network, wallet);
  const deferred: Array<() => Promise<void>> = [];
  const start = options.fromScratch ? emptyScanCursor() : readCursor(cursorKey);
  const cursor = await advanceScanCursor({ cursor: start, wallet, network, source, deferred });
  const walletBrowser = await loadWalletBrowser();
  const tree = cursor.noteTree === null ? null : walletBrowser.createWalletNoteTree(cursor.noteTree as never);
  const context = { agreeingNodes, nodesDisagree, notePath: (commitment: string) => (tree === null
    ? Promise.reject(new Error('no local note tree')) : walletBrowser.walletNoteTreePath(tree, commitment)) };
  const keyWallet = { seed: wallet.seedHex, ownerPk: wallet.ownerPk, spendSecret: wallet.spendSecret,
    viewPk: wallet.viewPk };
  const checks = await availabilityChecks(cursor.notes, keyWallet, context);
  const balance = summarizeScan(cursor.notes, pendingEntitlementsOf(cursor), checks,
    cursor.unrecognizedCommitmentCount);
  // Writes the cursor with where it came from and whether its root was confirmed, then runs what the scan deferred.
  const keep = async (marks: CursorMarks) => {
    writeCursor(cursorKey, { ...cursor, ...marks });
    for (const effect of deferred) await effect();
  };
  return { balance, cursor, keep };
}
export { carrySpendKeyIndexes, emptyScanCursor, pendingEntitlementsOf, type ScanCursor };
