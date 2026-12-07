import { describe, expect, it } from 'vitest';
import { nextScanAcc, scanAccOverBlocks, scanAccSeed } from 'zerosats-validator/scan-digests';
import type { NoteScanBlock } from '../src/api/node-client';
import { validateNotes } from '../src/api/node-scan-validation';
import { scanAccWindow } from '../src/wallet/scan-acc-window';
import { emptyScanCursor, forkHeight } from '../src/wallet/scan-cursor';

// Scan v2, item 3: the cursor keeps scanAcc after its last block and after each block of the rollback window.
const block = (height: number, extra: Record<string, unknown> = {}) => ({
  height, hash: height.toString(16).padStart(64, '0'), stateRoot: 'cd'.repeat(32), firstLeafIndex: 0, leafCount: 0,
  leaves: [], noteRoot: '0', payloads: [], refunds: [], nullifiers: [], mints: [], claims: [], ...extra,
});
// Blocks as the scan checks return them, with their wire form.
const served = (blocks: unknown[]) => (validateNotes({ height: 99, fromHeight: 0, nextHeight: null,
  scanAccVersion: 1, blocks }) as { blocks: NoteScanBlock[] }).blocks;
const seed = scanAccSeed('regtest');

describe('the scanAcc a cursor keeps', () => {
  it('is the same scanned incrementally as from scratch, and is kept for each block of the window', async () => {
    const all = served([block(5), block(6), block(7)]);
    const whole = await scanAccWindow(emptyScanCursor(), all, 'regtest');
    expect(whole.scanAcc).toBe(scanAccOverBlocks(seed, all.map((entry) => entry.wire!)));
    const first = await scanAccWindow(emptyScanCursor(), all.slice(0, 1), 'regtest');
    const rest = await scanAccWindow({ ...emptyScanCursor(), nextHeight: 6, ...first }, all.slice(1), 'regtest');
    expect(rest).toEqual(whole);
    expect(whole.recentBlocks.map((entry) => entry.scanAcc)).toEqual([nextScanAcc(seed, all[0].wire!),
      scanAccOverBlocks(seed, all.slice(0, 2).map((entry) => entry.wire!)), whole.scanAcc]);
  });

  it('refuses a node whose own scanAcc does not match its blocks', async () => {
    const right = nextScanAcc(seed, block(5));
    await expect(scanAccWindow(emptyScanCursor(), served([block(5, { scanAcc: right })]), 'regtest'))
      .resolves.toMatchObject({ scanAcc: right });
    await expect(scanAccWindow(emptyScanCursor(), served([block(5, { scanAcc: 'ee'.repeat(32) })]), 'regtest'))
      .rejects.toMatchObject({ code: 'SCAN_ACC_MISMATCH' });
  });

  it('leaves it unknown past a block without its wire form', async () => {
    const [checked] = served([block(5)]);
    const window = await scanAccWindow(emptyScanCursor(), [{ ...checked }], 'regtest');
    expect(window.scanAcc).toBeUndefined();
    expect(window.recentBlocks[0].scanAcc).toBeUndefined();
  });
});

// Fable review 13, M-1: the fork point compared block hashes only.
describe('the fork point of a cursor', () => {
  const cursor = { ...emptyScanCursor(), nextHeight: 7, recentBlocks: [
    { height: 5, hash: block(5).hash, noteRoot: '0', scanAcc: 'aa'.repeat(32) },
    { height: 6, hash: block(6).hash, noteRoot: '0', scanAcc: 'bb'.repeat(32) },
  ] };

  it('is the last block the node serves with the same hash', () => {
    expect(forkHeight(cursor, served([block(5), block(6)]))).toBe(6);
    expect(forkHeight(cursor, served([block(5), block(6, { hash: 'ff'.repeat(32) })]))).toBe(5);
    expect(forkHeight(cursor, served([block(5, { hash: 'ee'.repeat(32) }), block(6, { hash: 'ff'.repeat(32) })])))
      .toBeNull();
  });

  it('refuses a node that serves that block with another noteRoot or scanAcc', () => {
    expect(() => forkHeight(cursor, served([block(5), block(6, { noteRoot: '9' })])))
      .toThrow(expect.objectContaining({ code: 'NOTE_TREE_ROOT_MISMATCH' }));
    expect(() => forkHeight(cursor, served([block(5), block(6, { scanAcc: 'cc'.repeat(32) })])))
      .toThrow(expect.objectContaining({ code: 'SCAN_ACC_MISMATCH' }));
  });
});
