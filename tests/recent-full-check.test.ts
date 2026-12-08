import { afterEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_V2, ROOT_A, ROOT_B, freshFakeNodes, hold, nodeAnswers } from './helpers/two-node-fetch';

const nodes = vi.hoisted(() => ({ urls: ['http://node-1.test', 'http://node-2.test'] }));
vi.mock('../src/build-mode', () => ({ DATA_SOURCE: 'nodes', IS_DEMO_BUILD: false, NODE_URLS: nodes.urls }));

const v2 = (root: string) => nodeAnswers(root, { ruleVersion: 2, upgrade: CURRENT_V2 });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// Next-version item 2, nineteenth review L-4: what the latest full check found, so a spend without a second node is
// refused at once (second-node-rule.ts) instead of after the full check's grace periods.
describe('the latest full check\'s agreeing nodes', () => {
  it('are one while a node hangs, for 30 s, and none are known before a check or once it is old', async () => {
    // The answer checks load on first use; under fake timers they are loaded first (node-response-validation.ts).
    await import('../src/api/node-response-validation');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    freshFakeNodes({ 'node-1.test': v2(ROOT_A), 'node-2.test': v2(ROOT_A) });
    const ds = await import('../src/api/node-data-source');
    const { RECENT_FULL_CHECK_MS } = await import('../src/wallet/second-node-rule');
    expect(ds.recentFullCheckAgreeing(RECENT_FULL_CHECK_MS)).toBeUndefined();
    const openNode2 = hold((host, path) => host === 'node-2.test' && path !== '/nodes');
    const full = ds.getAgreeingNodesForWallet();
    await vi.advanceTimersByTimeAsync(30_000);
    expect((await full).nodes).toHaveLength(1);
    expect(ds.recentFullCheckAgreeing(RECENT_FULL_CHECK_MS)).toBe(1);
    await vi.advanceTimersByTimeAsync(RECENT_FULL_CHECK_MS);
    expect(ds.recentFullCheckAgreeing(RECENT_FULL_CHECK_MS)).toBeUndefined();
    openNode2();
    await expect(ds.getAgreeingNodesForWallet()).resolves.toMatchObject({ nodes: [{}, {}] });
    expect(ds.recentFullCheckAgreeing(RECENT_FULL_CHECK_MS)).toBe(2);
  });

  it('are none after a full check that failed', async () => {
    freshFakeNodes({ 'node-1.test': v2(ROOT_A), 'node-2.test': v2(ROOT_B) });
    const ds = await import('../src/api/node-data-source');
    await expect(ds.getAgreeingNodesForWallet()).rejects.toMatchObject({ code: 'NODE_DISAGREEMENT' });
    expect(ds.recentFullCheckAgreeing(30_000)).toBe(0);
  });
});
