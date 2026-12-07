// The connected wallet's balance in nodes mode, from a local scan of one agreeing node that the others confirm.
// Loaded on first use (src/api/index.ts), so key derivation and the scanner stay out of the app's entry bundle.
import { ACTIVE_NETWORK } from '../node/network';
import { NodeApiError } from './node-client';
import { getAgreeingNodesForWallet } from './node-data-source';
import type { CheckedNode } from './node-pool';
import { checkScanRoot, type ScanRootCheck } from '../wallet/agreed-note-root';
import { getActiveDerivedWallet } from '../wallet/key-derivation';
import { secondNodeRequired } from '../wallet/second-node-rule';
import { codedError } from '../wallet/node-transaction-shared';
import { scanNodeWallet, type NodeWallet, type NodeWalletBalance } from '../wallet/node-wallet-scan';
import {
  carrySpendKeyIndexes,
  CURSOR_STORAGE_PREFIX,
  emptyScanCursor,
  readCursor,
  writeCursor,
  type ScanCursor,
} from '../wallet/scan-cursor';
import { walletStorageKey } from '../wallet/view-key-indexes';

// Balance, claims and vouchers all come from one scan. A read while a scan runs shares it, and so does a read within
// this window after it ended: the window counts from the end, so a scan slower than the window is never started
// again beside itself. Signet 2026-11-29: counted from the start, each 15 s snapshot refresh began another full scan
// from height 0 while a slow node's first scan still ran (eight at once in one connect).
const WALLET_SCAN_REUSE_MS = 10_000;
type WalletScan = {
  ownerPk: string;
  result: Promise<NodeWalletBalance>;
  // null while the scan runs.
  endedAt: number | null;
  // Set by forgetNodeWalletScan: the next read scans again, after this scan ends.
  stale: boolean;
};
let lastWalletScan: WalletScan | null = null;

function connectedNodeWallet() {
  const derived = getActiveDerivedWallet();
  if (!derived) throw new NodeApiError('WALLET_NOT_CONNECTED', 'connect a wallet to read its balance');
  return derived;
}

function reusable(scan: WalletScan, ownerPk: string): boolean {
  if (scan.ownerPk !== ownerPk || scan.stale) return false;
  return scan.endedAt === null || Date.now() - scan.endedAt < WALLET_SCAN_REUSE_MS;
}

// The scan behind every read of the connected wallet: the running or recent one, or a new one. A new one waits for a
// running one (one scan at a time), so it starts from the cursor that one wrote and reads only newer blocks.
function walletScan(): WalletScan {
  const derived = connectedNodeWallet();
  const previous = lastWalletScan;
  if (previous && reusable(previous, derived.ownerPk)) return previous;
  const wallet: NodeWallet = { seedHex: derived.seed, ownerPk: derived.ownerPk, spendSecret: derived.spendSecret,
    viewSecretHex: derived.viewSecret, viewPk: derived.viewPk, zsatAddress: derived.address };
  const running = previous?.endedAt === null ? previous.result.catch(() => undefined) : undefined;
  const result = (running ?? Promise.resolve()).then(() => scanAndConfirm(wallet));
  const scan: WalletScan = { ownerPk: derived.ownerPk, result, endedAt: null, stale: false };
  lastWalletScan = scan;
  result.then(() => {
    scan.endedAt = Date.now();
  }, () => {
    scan.endedAt = Date.now();
    if (lastWalletScan === scan) lastWalletScan = null;
  });
  return scan;
}

export function readNodeWalletBalance(): Promise<NodeWalletBalance> {
  try {
    return walletScan().result;
  } catch (error) {
    return Promise.reject(error);
  }
}

// Wallets (ownerPk) another node contradicted. Their balance stays withheld until another node confirms a scan's root
// again: a node that does not answer, a refresh with nothing new, or no other node left to ask does not clear it.
// Each try scans from scratch, so tries are spaced out: 30 s after the first contradiction (Fable review 2026-11-29
// L-4). The wait doubles, up to 2 minutes, only when another node contradicts the root again; a try that no other node
// could confirm (a silent or lagging node, none left to ask) waits the same again (third review L-a).
const CONTRADICTED_RETRY_FIRST_MS = 30_000;
const CONTRADICTED_RETRY_MAX_MS = 2 * 60_000;
const contradictedWallets = new Map<string, { retryAt: number; delayMs: number }>();

function recordContradiction(ownerPk: string, contradictedAgain: boolean): void {
  const previous = contradictedWallets.get(ownerPk);
  let delayMs = previous?.delayMs ?? CONTRADICTED_RETRY_FIRST_MS;
  if (previous && contradictedAgain) delayMs = Math.min(delayMs * 2, CONTRADICTED_RETRY_MAX_MS);
  contradictedWallets.set(ownerPk, { retryAt: Date.now() + delayMs, delayMs });
}

// The scanned node comes first: the cursor's own source while it is still agreeing (a scan keeps to one node instead
// of rolling back and forth between two), else the node that answered the full check first. Seventeenth review M-2:
// a node SCAN_LAG_BLOCKS or more behind the others goes last, the cursor's source included: its scan would end below
// the others, stay unchecked and keep spends held back for as long as it lags. Nineteenth review M-A: "the others" is
// the second-highest height the nodes report, not the highest, since that one is a single node's own claim: a lying
// node reporting its height two blocks up would otherwise put itself first. With two nodes the second-highest is the
// lower node's own height, so nothing is moved there and this applies with three nodes or more; on two, a lagging
// source keeps spends held back until it catches up, as the other node lagging two blocks does (agreed-note-root.ts).
const SCAN_LAG_BLOCKS = 2;

export function scanOrder(nodes: readonly CheckedNode[], source: string | undefined): CheckedNode[] {
  const top = nodes.map((node) => node.height).sort((a, b) => b - a)[1] ?? -Infinity;
  const lagging = (node: CheckedNode) => node.height <= top - SCAN_LAG_BLOCKS;
  const kept = nodes.find((node) => node.url === source && !lagging(node));
  const rest = nodes.filter((node) => node !== kept);
  return [...(kept ? [kept] : []), ...rest.filter((node) => !lagging(node)), ...rest.filter(lagging)];
}

// The source of the cursor the scan continues from. The cursor is dropped, for a scan from scratch, while the wallet
// is contradicted, and when no other node confirmed its root and its source left the agreeing nodes: what one node
// alone served is not continued from another (Fable review 2026-11-29 M-B).
function continuedSource(cursorKey: string, nodes: readonly CheckedNode[], contradicted: boolean): string | undefined {
  const cursor = readCursor(cursorKey);
  const sourceLeft = cursor.source !== undefined && !nodes.some((node) => node.url === cursor.source);
  if (contradicted || (sourceLeft && cursor.rootConfirmed !== true)) {
    writeCursor(cursorKey, emptyScanCursor());
    return undefined;
  }
  return cursor.source;
}

// Scans one node, then has the other agreeing nodes confirm the root the scan reached (checkScanRoot). Only then is
// the advanced cursor kept; when another node contradicts it, the cursor is dropped and the balance withheld
// (NOTE_ROOT_NOT_AGREED), and no other node is scanned instead. A node whose leaves do not add up to its own noteRoot
// (NOTE_TREE_ROOT_MISMATCH), or whose scanAcc does not (SCAN_ACC_MISMATCH), is not used; the next node is scanned
// instead. When every node reports such a mismatch from a cursor no other node confirmed, the fault may be the
// cursor's own tree: it is cleared and the nodes are scanned once more from scratch (third Fable review 2026-11-29
// L-c).
async function scanAndConfirm(wallet: NodeWallet): Promise<NodeWalletBalance> {
  const contradiction = contradictedWallets.get(wallet.ownerPk);
  if (contradiction && Date.now() < contradiction.retryAt) {
    throw codedError('NOTE_ROOT_NOT_AGREED', 'the nodes reported different note tree roots; retrying later');
  }
  const { fastestFirst, writesPaused } = await getAgreeingNodesForWallet();
  const cursorKey = await walletStorageKey(CURSOR_STORAGE_PREFIX, ACTIVE_NETWORK, wallet);
  const scan = (source: string | undefined) => scanFirstMatching(wallet, scanOrder(fastestFirst, source),
    writesPaused, contradiction !== undefined, cursorKey);
  const scanned = await scan(continuedSource(cursorKey, fastestFirst, contradiction !== undefined));
  if (scanned) return scanned;
  const cursor = readCursor(cursorKey);
  if (cursor.nextHeight > 0 && cursor.rootConfirmed !== true) {
    writeCursor(cursorKey, emptyScanCursor());
    const fromScratch = await scan(undefined);
    if (fromScratch) return fromScratch;
  }
  throw new NodeApiError('NOTE_TREE_ROOT_MISMATCH', 'no node returned leaves that match its note root');
}

// Nineteenth review M-A: 'behind' (another node a block below the scan's last one) is not marked as one node's balance,
// as for a moment after each block. A lying source serving one invented block above the others would keep it so, and
// its invented balance would show unmarked for good. So 'behind' is marked like 'unchecked' from the second scan in a
// row that ends in it, or once it has lasted BEHIND_MARK_AFTER_MS; a scan with any other result starts over.
const BEHIND_MARK_AFTER_MS = 30_000;
const behindWallets = new Map<string, { since: number; scans: number }>();

function behindTooLong(ownerPk: string, check: ScanRootCheck): boolean {
  if (check !== 'behind') {
    behindWallets.delete(ownerPk);
    return false;
  }
  const behind = behindWallets.get(ownerPk) ?? { since: Date.now(), scans: 0 };
  behind.scans += 1;
  behindWallets.set(ownerPk, behind);
  return behind.scans >= 2 || Date.now() - behind.since >= BEHIND_MARK_AFTER_MS;
}

// M13 (liar-node drill, 2026-11-30): a node that fails during the scan (5xx, no answer, a page that does not pass the
// checks) let the balance read fail although another agreeing node could serve it. The next node scans instead, once.
// Seventeenth review N-1: so does any other error the scan of a node ends in, such as the TypeError a record of the
// wrong shape throws in the scanner: a node that always answered first could otherwise keep every balance from
// showing. Nothing of the failed scan is kept: the cursor is only written once another node confirms a root (keep).

// The first node in `order` whose leaves add up to its noteRoot, scanned and confirmed; null when none does. Fable
// review 13, M-1: a cursor no other node confirmed is one node's word, so only that node continues it; another node
// (its source failed during the scan, say) scans from scratch rather than build on it.
async function scanFirstMatching(wallet: NodeWallet, order: readonly CheckedNode[], writesPaused: boolean,
  contradicted: boolean, cursorKey: string): Promise<NodeWalletBalance | null> {
  let failure: unknown = null;
  const kept = readCursor(cursorKey);
  for (const [index, node] of order.entries()) {
    let scanned: Awaited<ReturnType<typeof scanNodeWallet>>;
    try {
      const fromScratch = kept.rootConfirmed !== true && kept.source !== undefined && kept.source !== node.url;
      scanned = await scanNodeWallet({ wallet, network: ACTIVE_NETWORK, source: node.client,
        agreeingNodes: order.length, nodesDisagree: writesPaused, fromScratch });
    } catch (error) {
      if (/^(NOTE_TREE_ROOT_MISMATCH|SCAN_ACC_MISMATCH|NOTE_SCAN_ROOT_MISMATCH|NOTE_SCAN_PAGE_DISCONTINUITY)$/
        .test((error as { code?: string }).code ?? '')) continue;
      if (failure !== null || index === order.length - 1) throw error;
      failure = error;
      continue;
    }
    const others = order.filter((other) => other !== node);
    let check: ScanRootCheck;
    try {
      check = await checkScanRoot(scanned.cursor, others);
    } catch (error) {
      if ((error as { code?: string }).code === 'NOTE_ROOT_NOT_AGREED') recordContradiction(wallet.ownerPk, true);
      throw error;
    }
    const confirmedByOther = check === 'confirmed' && others.length > 0;
    if (contradicted && !confirmedByOther) {
      recordContradiction(wallet.ownerPk, false);
      throw codedError('NOTE_ROOT_NOT_AGREED', 'no other node has confirmed the note tree root again');
    }
    contradictedWallets.delete(wallet.ownerPk);
    await scanned.keep({ source: node.url, rootConfirmed: confirmedByOther });
    return { ...scanned.balance, scanRootUnchecked: check === 'unchecked' || behindTooLong(wallet.ownerPk, check) };
  }
  // The failed node's error says more than the others' mismatching leaves.
  if (failure !== null) throw failure;
  return null;
}

// The scan cursor after a current scan, for what a new transaction needs from it (the next MINT key index).
export async function readNodeWalletCursor(): Promise<ScanCursor> {
  const scan = walletScan();
  await scan.result;
  return cursorOf(scan.ownerPk);
}

// The scan cursor and the notes its balance counts as available (available-notes.ts), from one scan: a spend selects
// only from those (spendable-wallet-notes.ts), so it never offers more, or less, than the balance shows. Both are the
// scanned wallet's, even if another wallet was connected meanwhile.
// Seventeenth review M-3: in a build configured with two or more nodes, a scan no other node has confirmed yet (one
// was a block behind, or did not answer) is scanned once more, SPEND_RESCAN.waitMs later, before a spend or MINT
// relies on it, so a block that just arrived does not stop it as one node's word (second-node-rule.ts). An object, so a
// test can shorten the wait.
export const SPEND_RESCAN = { waitMs: 5_000 };

export async function readNodeWalletSpendState(): Promise<{
  cursor: ScanCursor; availableCommitments: ReadonlySet<string>;
}> {
  const read = async () => {
    const scan = walletScan();
    const balance = await scan.result;
    return { cursor: await cursorOf(scan.ownerPk), availableCommitments: new Set(balance.availableCommitments) };
  };
  const first = await read();
  if (first.cursor.rootConfirmed === true || !secondNodeRequired()) return first;
  await new Promise((resolve) => setTimeout(resolve, SPEND_RESCAN.waitMs));
  forgetNodeWalletScan();
  return read();
}

async function cursorOf(ownerPk: string): Promise<ScanCursor> {
  const storageKey = await walletStorageKey(CURSOR_STORAGE_PREFIX, ACTIVE_NETWORK, { ownerPk });
  const cursor = readCursor(storageKey);
  const notes = carrySpendKeyIndexes(cursor.notes);
  if (notes.some((note, index) => note.spendKeyIndex !== cursor.notes[index].spendKeyIndex)) {
    const updatedCursor = { ...cursor, notes };
    writeCursor(storageKey, updatedCursor);
    return updatedCursor;
  }
  return cursor;
}

// After a confirmed transaction the next read scans again instead of reusing the last scan.
export function forgetNodeWalletScan() {
  if (lastWalletScan) lastWalletScan.stale = true;
}
