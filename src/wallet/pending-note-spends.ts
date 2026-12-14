// Notes this page has already spent in a transaction that may not be final yet. The scan marks a note
// spent only when a block carries its nullifier, so until then the same note would be offered to the next LIST,
// TRANSFER or STAKE, and the second transaction would be invalid (same nullifier twice: AGENTS.md §8).
// The marks live in memory by commitment. They are also stored as opaque tags (pending-spend-store.ts), because a
// page reload or a second tab otherwise forgets them while the transaction is still unconfirmed (signet 2026-11-20:
// two transactions spent the notes of an earlier unconfirmed transfer, and both were invalid on chain).
// A mark outlives the confirmation: a reorg can drop the block, and the note then shows as unspent while its
// transaction is back in the mempool (E6 case 5). While the block stands the mark changes nothing: the note is spent.
import type { TransactionState } from '../api/types';
import { ACTIVE_NETWORK } from '../node/network';
import type { ScannedNote } from './scan-cursor';
import { CONFIRMATION_TIMEOUT_MS } from './node-transaction-shared';
import {
  createPendingSpendTags, readStoredPendingTags, writeStoredPendingTags, type PendingSpendTags,
} from './pending-spend-store';

// commitment -> when (ms) this page stops treating the note as pending.
const pendingUntilByCommitment = new Map<string, number>();

// A pending mark lasts one confirmation wait (CONFIRMATION_TIMEOUT_MS) from when it is set; it is set again when the
// wait for the transaction ends, confirmed or not. After that the transaction is taken as final, dropped or replaced,
// so the note does not stay unusable for the rest of the session. The price: when an own transaction confirms but the
// protocol rules find it invalid, its notes can be spent again only after that time.
export function markNotesPendingSpend(commitments: readonly string[], nowMs: number = Date.now()): void {
  const until = nowMs + CONFIRMATION_TIMEOUT_MS;
  for (const commitment of commitments) pendingUntilByCommitment.set(commitment, until);
  storeTags(commitments, until, nowMs);
}

// The tags of the wallet whose notes were loaded last (loadPendingNoteSpends): marks set afterwards are stored
// under them. Tags of earlier loads of the same wallet are kept: a note is spent, so no longer loaded, when its mark
// is set again at the confirmation. A commitment without a tag (another wallet's) is held in memory only.
let storedTags: PendingSpendTags | null = null;

// Stores the tags of these commitments, keeping the other stored marks.
function storeTags(commitments: readonly string[], until: number, nowMs: number): void {
  if (storedTags === null) return;
  const tags = commitments.flatMap((commitment) => storedTags?.tagByCommitment.get(commitment) ?? []);
  if (tags.length === 0) return;
  const kept = readStoredPendingTags(storedTags.storageKey, nowMs).filter((entry) => !tags.includes(entry.tag));
  writeStoredPendingTags(storedTags.storageKey, [...kept, ...tags.map((tag) => ({ tag, until }))]);
}

type SpendingWallet = { ownerPk: string; seed: string };

// Brings the marks stored for this wallet (by an earlier page load, or another tab) into memory, for the notes that
// are still unspent on chain, and remembers the wallet's tags so that new marks are stored too.
export async function loadPendingNoteSpends(
  wallet: SpendingWallet,
  notes: readonly ScannedNote[],
  nowMs: number = Date.now(),
): Promise<void> {
  const unspent = notes.filter((note) => note.spent === false).map((note) => note.commitment);
  const tags = await createPendingSpendTags(
    { network: ACTIVE_NETWORK, ownerPk: wallet.ownerPk, seedHex: wallet.seed }, unspent);
  const earlier = storedTags?.storageKey === tags.storageKey ? storedTags.tagByCommitment : [];
  storedTags = { ...tags, tagByCommitment: new Map([...earlier, ...tags.tagByCommitment]) };
  const untilByTag = new Map(readStoredPendingTags(tags.storageKey, nowMs).map((entry) => [entry.tag, entry.until]));
  for (const [commitment, tag] of tags.tagByCommitment) {
    const until = untilByTag.get(tag);
    if (until !== undefined && (pendingUntilByCommitment.get(commitment) ?? 0) < until) {
      pendingUntilByCommitment.set(commitment, until);
    }
  }
}

// The codes a spend fails with when the notes it may use do not cover it.
const NOTE_SHORTAGE_CODES = new Set([
  'INSUFFICIENT_ZSAT', 'INSUFFICIENT_CREDITS', 'TRANSFER_VOUCHERS_INSUFFICIENT', 'STAKE_NOTES_CHANGED',
]);

// The unspent, available notes of the last spendableNotes call, held back or not.
let lastUnspent: readonly string[] = [];

// The code to show for a failed spend. While a pending mark holds back an unspent note of this wallet, a shortage is
// most likely that note: the user is told to wait for the confirmation instead of that the balance is too small. The
// mark of a note that is spent on chain holds nothing back.
export function spendFailureCode(code: string, nowMs: number = Date.now()): string {
  if (!NOTE_SHORTAGE_CODES.has(code)) return code;
  const anyHeld = lastUnspent.some((commitment) => isNotePendingSpend(commitment, nowMs));
  return anyHeld ? 'NOTES_PENDING_CONFIRMATION' : code;
}

export function isNotePendingSpend(commitment: string, nowMs: number = Date.now()): boolean {
  const pendingUntil = pendingUntilByCommitment.get(commitment);
  if (pendingUntil === undefined) return false;
  if (nowMs < pendingUntil) return true;
  pendingUntilByCommitment.delete(commitment);
  return false;
}

// The notes a new transaction may spend: those the balance counts as available (available-notes.ts, by commitment from
// the same scan) and still unspent in `notes`, less those a recent own transaction already spends.
export function spendableNotes(
  notes: readonly ScannedNote[],
  availableCommitments: ReadonlySet<string>,
  nowMs: number = Date.now(),
): ScannedNote[] {
  const unspent = notes.filter((note) => note.spent === false && availableCommitments.has(note.commitment));
  lastUnspent = unspent.map((note) => note.commitment);
  return unspent.filter((note) => !isNotePendingSpend(note.commitment, nowMs));
}

// Answers to a relay submission that the node gives before it signs or broadcasts anything (validator
// node-api/relay-quotes.mjs submit: the checks before onCommitPrepared, after which it releases the quote). Holding
// the notes after one of these would only block the retry the user is asked to make. Any other code, and no answer,
// is treated as possibly broadcast.
const RELAY_SUBMIT_NOT_STARTED_CODES = new Set([
  'RATE_LIMITED', 'RELAY_DISABLED', 'NODE_SYNCING',
  'QUOTE_OPERATION_MISMATCH', 'QUOTE_OUTPUT_MISMATCH', 'PAYOUT_SCRIPT_MISMATCH', 'QUOTE_NULLIFIER_MISMATCH',
  'INSUFFICIENT_VOUCHERS', 'INVALID_PROOF', 'UNKNOWN_NOTE_ROOT', 'NULLIFIER_ALREADY_SPENT', 'LIST_ANCHORS_INVALID',
  'RELAY_FUNDING_INPUT_SPENT', 'STALE_NOTE_STATE',
]);

export function relaySubmitMayHaveBroadcast(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code !== 'string' || !RELAY_SUBMIT_NOT_STARTED_CODES.has(code);
}

// Waits for the confirmation of a submitted transaction that spends `commitments`. However the wait ends, the notes are
// held for a further full wait: the transaction may still confirm, or a reorg may drop its block (as followNoteSpend).
export async function confirmHoldingNotes(
  commitments: readonly string[],
  awaitConfirmation: () => Promise<number>,
): Promise<number> {
  try {
    return await awaitConfirmation();
  } finally {
    markNotesPendingSpend(commitments);
  }
}

export function spentCommitments(inputs: readonly { note: ScannedNote }[]): string[] {
  return inputs.map((input) => input.note.commitment);
}

// Follows a transaction that spends `commitments`. `follow` receives the callback to call once the transaction may
// be on the network (sendAndFollow's onPossiblyBroadcast): from then the notes are pending, and for a further full wait
// from when following ends. A confirmed block may be dropped by a reorg, and after a failure past that point (the
// confirmation wait timed out, a step after the broadcast threw) the transaction may still confirm.
export async function *followNoteSpend(
  commitments: readonly string[],
  follow: (onPossiblyBroadcast: () => void) => AsyncGenerator<TransactionState>,
): AsyncGenerator<TransactionState> {
  let possiblyBroadcast = false;
  const states = follow(() => {
    possiblyBroadcast = true;
    markNotesPendingSpend(commitments);
  });
  try {
    yield* states;
  } finally {
    if (possiblyBroadcast) markNotesPendingSpend(commitments);
  }
}
