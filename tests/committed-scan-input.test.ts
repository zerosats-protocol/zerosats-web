import { describe, expect, it } from 'vitest';
import { m4V28ScanPages as recorded } from 'zerosats-validator/fixtures/scan-pages';
import { scanNotesForViewKeys } from 'zerosats-validator/market-settlement-browser';
import { scanAccOverBlocks } from 'zerosats-validator/scan-digests';
import type { NoteScanBlock } from '../src/api/node-client';
import { validateNotes } from '../src/api/node-scan-validation';
import { committedScanInput } from '../src/wallet/committed-scan-input';
import { emptyScanCursor } from '../src/wallet/scan-cursor';

// Scan v2, item 9: the scanner checks every block against what its stateRoot commits to. Recorded /notes/scan pages
// of a real regtest chain (validator 04c32d32e, heights 418-457: leaves, a nullifier, MINTs, CLAIMs, empty blocks)
// pass through the site's scan checks and into the scanner with its checks on.
const pageBlocks = () => recorded.pages.flatMap((page) => (validateNotes(structuredClone(page.body)) as {
  blocks: NoteScanBlock[] }).blocks);
// A cursor whose last block is the one before the recording.
const cursorBefore = () => ({ ...emptyScanCursor(), nextHeight: recorded.fromHeight, scanAcc: recorded.scanAccBefore,
  recentBlocks: [{ height: recorded.expectedStart.height, hash: '00'.repeat(32), noteRoot: recorded.expectedStart.noteRoot }],
  noteTree: { leafCount: recorded.expectedStart.leafCount } as never });
const scan = async (blocks: readonly NoteScanBlock[]) => scanNotesForViewKeys({
  ...await committedScanInput(cursorBefore(), blocks, 'regtest'), viewKeys: [],
} as never);

describe('the scanner input with committed-root checks', () => {
  it('starts where the cursor ends and is accepted for a real chain', async () => {
    const input = await committedScanInput(cursorBefore(), pageBlocks(), 'regtest');
    expect(input.expectedStart).toEqual(recorded.expectedStart);
    await expect(scan(pageBlocks())).resolves.toBeDefined();
  });

  it('starts from the network\'s first scanned block for a cursor that has scanned nothing', async () => {
    const input = await committedScanInput(emptyScanCursor(), [], 'regtest');
    expect(input.expectedStart).toMatchObject({ height: -1, leafCount: 0 });
  });

  it('refuses a block whose noteRoot, prior note root or frontier is not what the chain commits to', async () => {
    const changed = (index: number, field: string, value: unknown) => {
      const blocks = pageBlocks();
      Object.assign(blocks[index].wire as Record<string, unknown>, { [field]: value });
      if (field === 'noteRoot') blocks[index] = { ...blocks[index], noteRoot: String(value) };
      return blocks;
    };
    const mismatch = { code: 'NOTE_SCAN_ROOT_MISMATCH' };
    await expect(scan(changed(5, 'noteRoot', '12345'))).rejects.toMatchObject(mismatch);
    await expect(scan(changed(0, 'previousNoteRoot', '12345'))).rejects.toMatchObject({
      code: 'NOTE_SCAN_PAGE_DISCONTINUITY' });
    await expect(scan(changed(0, 'frontier', Array(32).fill('1')))).rejects.toMatchObject(mismatch);
  });

  it('gives over the wire blocks the scanAcc the node commits to at the last height', () => {
    expect(scanAccOverBlocks(recorded.scanAccBefore, pageBlocks().map((block) => block.wire!)))
      .toBe(recorded.scanCommitment.scanAcc);
  });
});
