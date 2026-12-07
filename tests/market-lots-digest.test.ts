import { describe, expect, it } from 'vitest';
import { LOTS_DIGEST_VERSION, lotsDigest } from 'zerosats-validator/scan-digests';
import type { MarketLotView, MarketLotsView } from '../src/api/node-market-types';
import { checkLotsDigests, KNOWN_LOTS_DIGEST_VERSION } from '../src/api/node-market-lots-digest';
import { projectAgreeingMarketLots } from '../src/api/node-market-lots';
import { validateLots } from '../src/api/node-market-lots-validation';

// Scan v2, item 8 (DESIGN-SCAN-V2 section 5, case 8): a node leaves a lot out, reports a smaller total, claims its
// list was cut short, or changes a lot's listing height.
const BLOCK = '11'.repeat(32);
const lot = (index: number, listedHeight = 20): MarketLotView => ({
  listingTxid: String(index).repeat(64).slice(0, 64), lotIndex: 0, unitPriceSats: 10, priceSats: '100000',
  valueAtomic: '1000000000000', status: 'open', nodePayoutScriptHex: null, assignedStakeTxid: null, listedHeight,
});
const LOTS = [lot(1), lot(2, 21), lot(3, 22)];
const digestOf = (lots: readonly MarketLotView[], height = 30) => lotsDigest({ network: 'regtest', height,
  blockHash: BLOCK, lots: lots.map((entry) => ({ ...entry, listedHeight: entry.listedHeight ?? null })) });
// A node's view: `lots` sent, `total` claimed, and the digest it reports (its own lots' unless given).
const view = (lots: MarketLotView[], options: { total?: number; digest?: string; height?: number } = {})
  : MarketLotsView => ({
  height: options.height ?? 30, total: options.total ?? lots.length, offset: 0, lots, blockHash: BLOCK,
  lotsDigestVersion: 1, lotsDigest: options.digest ?? digestOf(lots, options.height ?? 30),
});
const honest = () => view(LOTS);

describe('the lots digest of each node', () => {
  it('knows the version the pinned validator writes', () => {
    expect(KNOWN_LOTS_DIGEST_VERSION).toBe(LOTS_DIGEST_VERSION);
  });

  it('keeps nodes whose lots add up to their digest and agree', async () => {
    await expect(checkLotsDigests([honest(), honest()])).resolves.toMatchObject({ dropped: 0, disagreement: null });
  });

  it('leaves out a node that drops a lot but reports the honest digest', async () => {
    const checked = await checkLotsDigests([honest(), view(LOTS.slice(1), { digest: digestOf(LOTS) })]);
    expect(checked.dropped).toBe(1);
    expect(checked.views).toHaveLength(1);
  });

  it('falls back when a node consistently drops a lot, reporting a smaller total and its own digest', async () => {
    const checked = await checkLotsDigests([honest(), view(LOTS.slice(1))]);
    expect(checked).toMatchObject({ dropped: 0, disagreement: 'nodes at 30 give different lot digests or totals' });
    expect(projectAgreeingMarketLots(checked.views, checked.disagreement).map((entry) => entry.height))
      .toEqual([null, null, null]);
  });

  it('falls back when a node claims its list was cut short', async () => {
    const checked = await checkLotsDigests([honest(), view(LOTS.slice(1), { total: 4, digest: digestOf(LOTS) })]);
    expect(checked.disagreement).not.toBeNull();
  });

  it('falls back when a node gives a lot another listing height', async () => {
    const checked = await checkLotsDigests([honest(), view([lot(1, 3), LOTS[1], LOTS[2]])]);
    expect(checked.disagreement).not.toBeNull();
  });

  it('compares only nodes at the same height and block, and only a digest version this site knows', async () => {
    await expect(checkLotsDigests([honest(), view(LOTS.slice(1), { height: 31 })]))
      .resolves.toMatchObject({ disagreement: null });
    const unknown = { ...view(LOTS.slice(1), { digest: digestOf(LOTS) }), lotsDigestVersion: 2 };
    await expect(checkLotsDigests([honest(), unknown])).resolves.toMatchObject({ dropped: 0, disagreement: null });
  });

  it('is kept through the /market/lots check, and a malformed one refuses the answer', () => {
    const wire = { ...honest(), lots: LOTS };
    expect(validateLots(wire)).toMatchObject({ blockHash: BLOCK, lotsDigestVersion: 1, lotsDigest: wire.lotsDigest });
    expect(() => validateLots({ ...wire, lotsDigest: 'x' })).toThrow('lotsDigest');
  });
});

