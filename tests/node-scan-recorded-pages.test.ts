import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateScanResponse } from '../src/api/node-client-validation';
import { SCAN_PAGE_BYTE_BUDGET } from '../src/api/node-scan-validation';

// Two /notes/scan answers the regtest node gave in the rule upgrade E2E (run 4, 2026-11-26): the largest full page
// (144 blocks from 12068, around the mint close, going on at 12212) and the tip page from 15390 with a cancelled lot's
// REFUND, a LIST, a BUY and a TRANSFER after rule v2 took effect. Fields the page checks never read (frontier,
// previousNoteRoot, stateRootGroupRoots, payloadDecodeFailureCount) are left out to keep the fixture small; every
// checked field is as the node sent it, and wireBytes is the answer's size on the wire. No page carries an upgrade
// rule hash. All 255 pages recorded in that run passed these checks; none was ended early by the byte budget (the
// largest was 329 KB), so that shape is tested against the node's own server (node-scan-real-node.test.ts).
type RecordedBlock = Record<string, unknown> & { height: number; newCommitments: Array<{ type: string }> };
type Recorded = { path: string; wireBytes: number;
  view: { fromHeight: number; nextHeight: number | null; height: number; blocks: RecordedBlock[] } };
const PAGES = JSON.parse(readFileSync(new URL('./fixtures/notes-scan-pages-regtest.json', import.meta.url), 'utf8')) as
  { fullPage: Recorded; tipPage: Recorded };

describe('recorded /notes/scan answers', () => {
  it('accept a full page that goes on at nextHeight', async () => {
    const { path, wireBytes, view } = PAGES.fullPage;
    const checked = await validateScanResponse(path, view, wireBytes) as Recorded['view'];
    expect(checked.blocks).toHaveLength(144);
    expect([checked.blocks[0].height, checked.blocks[143].height, checked.nextHeight]).toEqual([12068, 12211, 12212]);
  });

  it('accept the tip page with the trades after an upgrade', async () => {
    const { path, wireBytes, view } = PAGES.tipPage;
    const checked = await validateScanResponse(path, view, wireBytes) as Recorded['view'];
    expect(checked.nextHeight).toBeNull();
    expect(checked.blocks.at(-1)?.height).toBe(checked.height);
    expect(new Set(checked.blocks.flatMap((block) => block.newCommitments.map((entry) => entry.type))))
      .toEqual(new Set(['REFUND', 'LIST', 'BUY', 'TRANSFER']));
  });

  it('refuse the same answers once changed', async () => {
    const { path, view } = PAGES.tipPage;
    const traded = view.blocks.findIndex((block) => block.newCommitments.length > 1);
    const blocks = view.blocks.map((block, index) => (index === traded
      ? { ...block, newCommitments: block.newCommitments.slice(1) } : block));
    await expect(validateScanResponse(path, { ...view, blocks }, undefined)).rejects.toThrow('one record per new leaf');
    await expect(validateScanResponse(path.replace('limit=144', 'limit=8'), view, undefined))
      .rejects.toThrow('requested range');
    await expect(validateScanResponse(PAGES.fullPage.path, PAGES.fullPage.view, SCAN_PAGE_BYTE_BUDGET + 20_000))
      .rejects.toMatchObject({ code: 'SCAN_PAGE_TOO_LARGE' });
  });
});
