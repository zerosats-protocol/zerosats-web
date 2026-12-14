import { describe, expect, it, vi } from 'vitest';
import type { TransactionState } from '../src/api/types';
import { CONFIRMATION_TIMEOUT_MS } from '../src/wallet/node-transaction-shared';
import {
  confirmHoldingNotes, followNoteSpend, isNotePendingSpend, markNotesPendingSpend, relaySubmitMayHaveBroadcast,
  spendFailureCode, spendableNotes, spentCommitments,
} from '../src/wallet/pending-note-spends';
import * as firstModule from '../src/wallet/pending-note-spends';
import type { ScannedNote } from '../src/wallet/scan-cursor';

const txid = 'ab'.repeat(32);

function note(commitment: string, extra: Partial<ScannedNote> = {}): ScannedNote {
  return { commitment, spent: false, ...extra };
}

// What readSpendableWalletNotes does with the notes of one scan, every one of them available to the balance.
type PendingSpendsModule = typeof firstModule;
async function spendable(module: PendingSpendsModule, wallet: { ownerPk: string; seed: string }, notes: ScannedNote[]) {
  await module.loadPendingNoteSpends(wallet, notes);
  return module.spendableNotes(notes, new Set(notes.map((entry) => entry.commitment)));
}

async function collect(states: AsyncGenerator<TransactionState>): Promise<string[]> {
  const seen: string[] = [];
  for await (const state of states) seen.push(state.status);
  return seen;
}

describe('spendable notes', () => {
  it('offers only notes the balance counts as available, still unspent, and not pending in an own transaction', () => {
    const notes = [
      note('rule-unspent'),
      note('rule-spent', { spent: true }),
      note('rule-unknown', { spent: 'unknown' }),
      note('rule-not-available'),
      note('rule-verified-refund', { refund: true }),
      note('rule-pending'),
    ];
    const available = new Set(['rule-unspent', 'rule-spent', 'rule-unknown', 'rule-verified-refund', 'rule-pending']);
    markNotesPendingSpend(['rule-pending'], 1_000);
    expect(spendableNotes(notes, available, 1_000).map((entry) => entry.commitment))
      .toEqual(['rule-unspent', 'rule-verified-refund']);
  });

  it('keeps a note pending for exactly as long as the page waits for a confirmation', () => {
    markNotesPendingSpend(['expiry-note'], 5_000);
    expect(isNotePendingSpend('expiry-note', 5_000 + CONFIRMATION_TIMEOUT_MS - 1)).toBe(true);
    expect(isNotePendingSpend('expiry-note', 5_000 + CONFIRMATION_TIMEOUT_MS)).toBe(false);
    // Once it has lapsed the mark is gone, also for an earlier clock reading.
    expect(isNotePendingSpend('expiry-note', 5_000)).toBe(false);
  });

  it('reads the commitments of the inputs a transaction spends', () => {
    expect(spentCommitments([{ note: note('input-a') }, { note: note('input-b') }])).toEqual(['input-a', 'input-b']);
  });
});

describe('following a transaction that spends notes', () => {
  // E6 case 5: a reorg can drop the confirmed block, and the note then shows as unspent again.
  it('holds the notes from the broadcast, and for a full wait after the confirmation', async () => {
    const pendingAtEachState: boolean[] = [];
    const states = followNoteSpend(['follow-note'], async function* (onPossiblyBroadcast) {
      yield { status: 'proving' };
      onPossiblyBroadcast();
      yield { status: 'signed', txid };
      yield { status: 'mempool', txid };
      yield { status: 'confirmed', txid, height: 7 };
    });
    for await (const state of states) {
      pendingAtEachState.push(isNotePendingSpend('follow-note'));
      expect(['proving', 'signed', 'mempool', 'confirmed']).toContain(state.status);
    }
    expect(pendingAtEachState).toEqual([false, true, true, true]);
    expect(isNotePendingSpend('follow-note', Date.now() + CONFIRMATION_TIMEOUT_MS - 1_000)).toBe(true);
    expect(isNotePendingSpend('follow-note', Date.now() + CONFIRMATION_TIMEOUT_MS)).toBe(false);
  });

  it('does not hold the notes when the transaction fails before it may have been broadcast', async () => {
    const states = followNoteSpend(['unsent-note'], async function* () {
      yield { status: 'proving' };
      throw Object.assign(new Error('wallet declined'), { code: 'WALLET_REQUEST_REJECTED' });
    });
    await expect(collect(states)).rejects.toThrow('wallet declined');
    expect(isNotePendingSpend('unsent-note')).toBe(false);
  });

  it('holds the notes when a step right after the broadcast throws, before any state was shown', async () => {
    const states = followNoteSpend(['after-broadcast-note'], async function* (onPossiblyBroadcast) {
      onPossiblyBroadcast();
      throw new Error('storage quota exceeded');
    });
    await expect(collect(states)).rejects.toThrow('storage quota exceeded');
    expect(isNotePendingSpend('after-broadcast-note')).toBe(true);
  });

  it('holds the notes for a further full wait when the confirmation wait times out', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_000_000);
      const states = followNoteSpend(['waiting-note'], async function* (onPossiblyBroadcast) {
        onPossiblyBroadcast();
        yield { status: 'mempool', txid };
        // The page's own wait runs out: a full wait after the broadcast.
        vi.setSystemTime(1_000_000 + CONFIRMATION_TIMEOUT_MS);
        throw Object.assign(new Error('not confirmed yet'), { code: 'NOT_CONFIRMED' });
      });
      await expect(collect(states)).rejects.toThrow('not confirmed');
      // The first mark has lapsed by now; only the mark set at the failure still holds the note.
      const failedAt = 1_000_000 + CONFIRMATION_TIMEOUT_MS;
      expect(isNotePendingSpend('waiting-note', failedAt)).toBe(true);
      expect(isNotePendingSpend('waiting-note', failedAt + CONFIRMATION_TIMEOUT_MS - 1)).toBe(true);
      expect(isNotePendingSpend('waiting-note', failedAt + CONFIRMATION_TIMEOUT_MS)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a relayed transfer holds its notes for a further full wait however its confirmation wait ends', async () => {
    await expect(confirmHoldingNotes(['relay-wait-note'], async () => {
      throw Object.assign(new Error('not confirmed yet'), { code: 'NOT_CONFIRMED' });
    })).rejects.toThrow('not confirmed');
    expect(isNotePendingSpend('relay-wait-note')).toBe(true);
    expect(await confirmHoldingNotes(['relay-confirmed-note'], async () => 21)).toBe(21);
    expect(isNotePendingSpend('relay-confirmed-note')).toBe(true);
  });
});

describe('relay submission failures', () => {
  it('treats an answer given before the node claims the quote as nothing broadcast', () => {
    const refusedBeforeSigning = [
      'RATE_LIMITED', 'RELAY_DISABLED', 'NODE_SYNCING', 'QUOTE_OPERATION_MISMATCH', 'QUOTE_OUTPUT_MISMATCH',
      'PAYOUT_SCRIPT_MISMATCH', 'QUOTE_NULLIFIER_MISMATCH', 'INSUFFICIENT_VOUCHERS', 'INVALID_PROOF',
      'UNKNOWN_NOTE_ROOT', 'NULLIFIER_ALREADY_SPENT', 'LIST_ANCHORS_INVALID', 'RELAY_FUNDING_INPUT_SPENT',
      'STALE_NOTE_STATE',
    ];
    for (const code of refusedBeforeSigning) expect(relaySubmitMayHaveBroadcast({ code })).toBe(false);
  });

  it('treats every other failure, coded or not, as possibly broadcast', () => {
    expect(relaySubmitMayHaveBroadcast({ code: 'RELAY_REVEAL_FAILED' })).toBe(true);
    expect(relaySubmitMayHaveBroadcast({ code: 'RELAY_UNAVAILABLE' })).toBe(true);
    expect(relaySubmitMayHaveBroadcast(new TypeError('Failed to fetch'))).toBe(true);
    expect(relaySubmitMayHaveBroadcast(null)).toBe(true);
  });
});

describe('pending marks across a page reload', () => {
  const wallet = { ownerPk: '4242', seed: 'ab'.repeat(32) };
  const stored = new Map<string, string>();
  const fakeStorage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  };

  it('holds a note again after the in-memory marks are gone, and stores no commitment', async () => {
    vi.stubGlobal('localStorage', fakeStorage);
    try {
      const notes = [note('reload-spent'), note('reload-other')];
      expect((await spendable(firstModule, wallet, notes)).map((entry) => entry.commitment))
        .toEqual(['reload-spent', 'reload-other']);
      markNotesPendingSpend(['reload-spent']);

      // What is in storage names neither note: one 64-hex tag and a time.
      const storedText = [...stored.values()].join('');
      expect(storedText).not.toContain('reload-spent');
      const entries = JSON.parse([...stored.values()][0]) as Array<{ tag: string; until: number }>;
      expect(entries).toHaveLength(1);
      expect(entries[0].tag).toMatch(/^[0-9a-f]{64}$/);
      expect([...stored.keys()][0]).not.toContain(wallet.ownerPk);

      // A reload empties the module's memory; the stored tag brings the mark back for the same wallet.
      vi.resetModules();
      const reloaded = await import('../src/wallet/pending-note-spends');
      expect(reloaded.isNotePendingSpend('reload-spent')).toBe(false);
      expect((await spendable(reloaded, wallet, notes)).map((entry) => entry.commitment))
        .toEqual(['reload-other']);

      // Another wallet in the same browser derives other tags and is not affected.
      const otherWallet = { ownerPk: '9999', seed: 'cd'.repeat(32) };
      vi.resetModules();
      const otherSession = await import('../src/wallet/pending-note-spends');
      expect((await spendable(otherSession, otherWallet, notes)).map((entry) => entry.commitment))
        .toEqual(['reload-spent', 'reload-other']);

      // Set again at the confirmation, when the last load saw the note spent and gave it no tag: stored all the same,
      // so the note is held after a reload once a reorg shows it as unspent.
      expect(await spendable(reloaded, wallet, [note('reload-spent', { spent: true })])).toEqual([]);
      reloaded.markNotesPendingSpend(['reload-spent'], Date.now() + 60_000);
      const renewed = JSON.parse([...stored.values()][0]) as Array<{ tag: string; until: number }>;
      expect(renewed.map((entry) => entry.tag)).toEqual(entries.map((entry) => entry.tag));
      expect(renewed[0].until).toBeGreaterThan(entries[0].until);
    } finally {
      vi.unstubAllGlobals();
      stored.clear();
    }
  });

  it('ignores stored marks that have lapsed or are malformed', async () => {
    vi.stubGlobal('localStorage', fakeStorage);
    try {
      const notes = [note('lapsed-note')];
      await spendable(firstModule, wallet, notes);
      markNotesPendingSpend(['lapsed-note'], Date.now() - CONFIRMATION_TIMEOUT_MS - 1);
      const key = [...stored.keys()][0];
      const lapsed = JSON.parse(stored.get(key)!) as Array<{ tag: string; until: number }>;
      stored.set(key, JSON.stringify([...lapsed, { tag: 'not-hex', until: Date.now() + 60_000 }, 'junk']));
      vi.resetModules();
      const reloaded = await import('../src/wallet/pending-note-spends');
      expect((await spendable(reloaded, wallet, notes)).map((entry) => entry.commitment))
        .toEqual(['lapsed-note']);
    } finally {
      vi.unstubAllGlobals();
      stored.clear();
    }
  });

  it('works without browser storage: the marks then hold in memory only', async () => {
    const notes = [note('no-storage-note')];
    await spendable(firstModule, wallet, notes);
    markNotesPendingSpend(['no-storage-note']);
    expect((await spendable(firstModule, wallet, notes)).map((entry) => entry.commitment)).toEqual([]);
  });
});

describe('what a failed spend is called while notes are pending', () => {
  it('names the pending transaction instead of a shortage, only while a mark holds back an unspent note', () => {
    const read = (spent: boolean) => spendableNotes([note('failure-code-note', { spent }), note('failure-other')],
      new Set(['failure-code-note', 'failure-other']));
    read(false);
    expect(spendFailureCode('INSUFFICIENT_CREDITS')).toBe('INSUFFICIENT_CREDITS');
    markNotesPendingSpend(['failure-code-note']);
    for (const code of ['INSUFFICIENT_ZSAT', 'INSUFFICIENT_CREDITS', 'TRANSFER_VOUCHERS_INSUFFICIENT']) {
      expect(spendFailureCode(code)).toBe('NOTES_PENDING_CONFIRMATION');
    }
    expect(spendFailureCode('WALLET_REQUEST_REJECTED')).toBe('WALLET_REQUEST_REJECTED');
    // Spent in a block: the mark lives on, but the shortage is a real one.
    read(true);
    expect(isNotePendingSpend('failure-code-note')).toBe(true);
    expect(spendFailureCode('INSUFFICIENT_ZSAT')).toBe('INSUFFICIENT_ZSAT');
    // The block is gone: the note is held back again, until the mark lapses.
    read(false);
    expect(spendFailureCode('INSUFFICIENT_ZSAT')).toBe('NOTES_PENDING_CONFIRMATION');
    expect(spendFailureCode('INSUFFICIENT_ZSAT', Date.now() + CONFIRMATION_TIMEOUT_MS)).toBe('INSUFFICIENT_ZSAT');
  });
});
