import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  appendWalletNoteTreeBlock, createWalletNoteTree, exportWalletNoteTree,
} from 'zerosats-validator/wallet-browser';
import { noteTreeRoot } from './helpers/note-tree-root';
import { NodeApiError } from '../src/api/node-client-errors';
import { checkNoteRootAgreement } from '../src/wallet/agreed-note-root';
import { emptyScanCursor, type ScanCursor } from '../src/wallet/scan-cursor';

const LEAVES = ['5', '6'];
const FAST = { waitMs: 50, pollMs: 10 };
let cursor: ScanCursor;
let root = '';

beforeAll(async () => {
  root = await noteTreeRoot(LEAVES);
  const tree = await appendWalletNoteTreeBlock(createWalletNoteTree(), {
    height: 7, firstLeafIndex: 0, leafCount: 2, leaves: LEAVES, noteRoot: root }, { track: new Set() });
  cursor = { ...emptyScanCursor(), nextHeight: 8, recentBlocks: [{ height: 7, hash: 'h7' }],
    noteTree: exportWalletNoteTree(tree) as ScanCursor['noteTree'] };
});

const SCAN_ACC = 'aa'.repeat(32);
// A node whose scan commitment for block 7 gives `noteRoot`, `hash` and `scanAcc` once it has been asked `behind`
// times; before that it has none there (404).
function node(noteRoot: () => string, hash = 'h7', behind = 0, scanAcc = SCAN_ACC) {
  let asked = 0;
  return { client: { get: async (path: string) => {
    asked += 1;
    expect(path).toBe('/notes/scan-commitment/7');
    if (asked <= behind) throw new NodeApiError('NOT_FOUND', 'no scan commitment at that height', 404);
    return { version: 1, height: 7, hash, stateRoot: 'cd'.repeat(32), noteRoot: noteRoot(), scanAcc };
  } } };
}

describe('the note tree root a spend is proven against', () => {
  it('goes ahead when every agreeing node reports the local root, or the only node does', async () => {
    await expect(checkNoteRootAgreement(cursor, [node(() => root), node(() => root)], FAST)).resolves.toBeUndefined();
    await expect(checkNoteRootAgreement(cursor, [node(() => root)], FAST)).resolves.toBeUndefined();
  });

  it('stops before anything is built when one node reports another root or block hash', async () => {
    await expect(checkNoteRootAgreement(cursor, [node(() => root), node(() => '99')], FAST))
      .rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED', message: '1 of 2 nodes report the note tree root' });
    await expect(checkNoteRootAgreement(cursor, [node(() => root), node(() => root, 'other')], FAST))
      .rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
    // Two of three report the local root, but the third reports a different one: not agreed either.
    await expect(checkNoteRootAgreement(cursor, [node(() => root), node(() => root), node(() => '99')], FAST))
      .rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
  });

  // On fake timers: on real ones the two 10 ms polls could run past the 50 ms wait while the machine was busy (gates
  // run beside a regtest E2E, 2026-11-29), and the node one block behind was given up on.
  it('waits for a node one block behind, and stops when it does not catch up in time', async () => {
    vi.useFakeTimers();
    try {
      const caughtUp = checkNoteRootAgreement(cursor, [node(() => root), node(() => root, 'h7', 2)], FAST);
      await vi.advanceTimersByTimeAsync(FAST.waitMs);
      await expect(caughtUp).resolves.toBeUndefined();
      const stillBehind = expect(checkNoteRootAgreement(cursor, [node(() => root), node(() => root, 'h7', 100)], FAST))
        .rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED', message: '1 of 2 nodes report the note tree root' });
      await vi.advanceTimersByTimeAsync(FAST.waitMs + FAST.pollMs);
      await stillBehind;
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes two of three when the third does not answer, and not one of two', async () => {
    const silent = { client: { get: async (): Promise<unknown> => {
      throw new NodeApiError('NODE_UNREACHABLE', 'offline');
    } } };
    await expect(checkNoteRootAgreement(cursor, [node(() => root), node(() => root), silent], FAST))
      .resolves.toBeUndefined();
    await expect(checkNoteRootAgreement(cursor, [node(() => root), silent], FAST))
      .rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
  });

  // Scan v2: where the cursor knows the scanAcc of its last block, the nodes must commit to the same one.
  it('stops when a node commits to another scanAcc for the block, though its root is the same', async () => {
    const withScanAcc = { ...cursor, recentBlocks: [{ height: 7, hash: 'h7', scanAcc: SCAN_ACC }] };
    await expect(checkNoteRootAgreement(withScanAcc, [node(() => root), node(() => root)], FAST))
      .resolves.toBeUndefined();
    await expect(checkNoteRootAgreement(withScanAcc, [node(() => root), node(() => root, 'h7', 0, 'bb'.repeat(32))],
      FAST)).rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED', message: '1 of 2 nodes report the note tree root' });
  });

  it('counts a node with no commitment in a version this site knows as not reporting the root', async () => {
    const unknownVersion = { client: { get: async () => ({ version: 2, height: 7, hash: 'h7',
      stateRoot: 'cd'.repeat(32), noteRoot: root, scanAcc: SCAN_ACC }) } };
    await expect(checkNoteRootAgreement(cursor, [node(() => root), unknownVersion], FAST))
      .rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED', message: '1 of 2 nodes report the note tree root' });
  });

  it('refuses without a local note tree', async () => {
    await expect(checkNoteRootAgreement({ ...cursor, noteTree: null }, [node(() => root)], FAST))
      .rejects.toMatchObject({ code: 'TRANSFER_NOTES_CHANGED' });
  });
});
