import { afterEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_V2, ROOT_A, freshFakeNodes, hold, nodeAnswers } from './helpers/two-node-fetch';

const nodes = vi.hoisted(() => ({ urls: ['http://node-1.test', 'http://node-2.test'] }));
vi.mock('../src/build-mode', () => ({ DATA_SOURCE: 'nodes', IS_DEMO_BUILD: false, NODE_URLS: nodes.urls }));

const listingId = 'ab'.repeat(32);
const lot = { listingId, lotIndex: 0 };
const presigs = (indexes: number[]) => ({
  [`/listings/${listingId}/presigs`]: { revealTxid: listingId, presigs: indexes.map((lotIndex) => ({
    lotIndex, psbt: 'cHNidA==' })) },
});
const v2 = { ruleVersion: 2, upgrade: CURRENT_V2 };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// Fable review 2026-11-25, C6: presignature availability asked only the nodes of the display check, so a lot whose
// presignature only the slow node held was shown as not buyable, although a BUY accepts it from any agreeing node.
describe('a lot whose seller presignature only the slow node holds', () => {
  it('is not reported unbuyable before that node is asked, and is buyable once it answers', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    freshFakeNodes({
      'node-1.test': { ...nodeAnswers(ROOT_A, v2), ...presigs([]) },
      'node-2.test': { ...nodeAnswers(ROOT_A, v2), ...presigs([0]) },
    });
    // The answer checks load on first use; under fake timers they are loaded first (node-response-validation.ts).
    await import('../src/api/node-response-validation');
    const openNode2 = hold((host) => host === 'node-2.test');
    const { readAgreeingBuyPresignAvailability } = await import('../src/market/agreeing-presign-availability');
    const partial = vi.fn();
    const statuses = readAgreeingBuyPresignAvailability([lot], partial);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(partial).toHaveBeenCalledWith({});
    openNode2();
    await expect(statuses).resolves.toEqual({ [`${listingId}:0`]: 'ready' });
  });

  it('is reported waiting when no agreeing node holds one', async () => {
    freshFakeNodes({
      'node-1.test': { ...nodeAnswers(ROOT_A, v2), ...presigs([]) },
      'node-2.test': { ...nodeAnswers(ROOT_A, v2), ...presigs([]) },
    });
    const { readAgreeingBuyPresignAvailability } = await import('../src/market/agreeing-presign-availability');
    await expect(readAgreeingBuyPresignAvailability([lot])).resolves.toEqual({ [`${listingId}:0`]: 'waiting' });
  });
});
