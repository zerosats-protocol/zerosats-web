import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CURRENT_V2, HEIGHT, ROOT_A, ROOT_B, freshFakeNodes, hold, nodeAnswers, requestsTo,
} from './helpers/two-node-fetch';

const nodes = vi.hoisted(() => ({ urls: ['http://node-1.test', 'http://node-2.test'] }));
vi.mock('../src/build-mode', () => ({ DATA_SOURCE: 'nodes', IS_DEMO_BUILD: false, NODE_URLS: nodes.urls }));

const v2 = (root: string) => nodeAnswers(root, { ruleVersion: 2, upgrade: CURRENT_V2 });
const fakeTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// Fable review 2026-11-25, C4: the status page showed the warnings of whichever check finished last, so a display
// check's NODE_SLOW replaced a full check's NODE_DISAGREEMENT; and discovery replacing the pool dropped them all.
describe('the node warnings the status page shows', () => {
  it('shows a display check\'s slow node and a full check\'s disagreement together, whichever ends last', async () => {
    fakeTimers();
    freshFakeNodes({ 'node-1.test': v2(ROOT_A), 'node-2.test': v2(ROOT_B) });
    const ds = await import('../src/api/node-data-source');
    // The answer checks load on first use; under fake timers they are loaded first (node-response-validation.ts).
    await import('../src/api/node-response-validation');
    const openNode2 = hold((host) => host === 'node-2.test');
    const full = ds.getAgreeingNodesForWallet().catch((error) => error);
    const display = ds.getAgreeingNodesForDisplay();
    await vi.advanceTimersByTimeAsync(1_000);
    await display;
    expect(ds.getNodeWarnings()).toEqual([{ url: 'http://node-2.test', code: 'NODE_SLOW' }]);
    openNode2();
    await expect(full).resolves.toMatchObject({ code: 'NODE_DISAGREEMENT' });
    expect(ds.getNodeWarnings()).toEqual([
      { url: '', code: 'NODE_DISAGREEMENT' }, { url: 'http://node-2.test', code: 'NODE_SLOW' },
    ]);
  });

  it('are kept when discovery replaces the pool after a check', async () => {
    fakeTimers();
    freshFakeNodes({ 'node-1.test': v2(ROOT_A), 'node-2.test': v2(ROOT_A) });
    const openDiscovery = hold((_host, path) => path === '/nodes');
    const openNode2 = hold((host, path) => host === 'node-2.test' && path !== '/nodes');
    const ds = await import('../src/api/node-data-source');
    const display = ds.getAgreeingNodesForDisplay();
    await vi.advanceTimersByTimeAsync(1_000);
    await display;
    openDiscovery();
    await vi.advanceTimersByTimeAsync(0);
    expect(requestsTo('node-1.test', '/nodes') + requestsTo('node-2.test', '/nodes')).toBeGreaterThan(0);
    expect(ds.getNodeWarnings()).toEqual([{ url: 'http://node-2.test', code: 'NODE_SLOW' }]);
    openNode2();
  });

  it('a slow node on another root: the page shows the fast one, a transaction is refused, and the next display '
    + 'read checks afresh instead of reusing the fast node alone', async () => {
    fakeTimers();
    freshFakeNodes({ 'node-1.test': v2(ROOT_A), 'node-2.test': v2(ROOT_B) });
    const ds = await import('../src/api/node-data-source');
    const openNode2 = hold((host) => host === 'node-2.test');
    const display = ds.getAgreeingNodesForDisplay();
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await display).nodes.map((node) => node.url)).toEqual(['http://node-1.test']);
    const full = ds.getAgreeingNodesForWallet().catch((error) => error);
    openNode2();
    await expect(full).resolves.toMatchObject({ code: 'NODE_DISAGREEMENT' });
    await expect(ds.getNodeClient()).rejects.toMatchObject({ code: 'NODE_DISAGREEMENT' });
    const digestReads = requestsTo('node-1.test', '/digests/10');
    await expect(ds.getAgreeingNodesForDisplay()).rejects.toMatchObject({ code: 'NODE_DISAGREEMENT' });
    expect(requestsTo('node-1.test', '/digests/10')).toBe(digestReads + 1);
  });
});

// N2 (Fable re-review 2026-11-25): ending one reuse was not enough; the next display check took the fast node alone
// again after 1 s. Until a full check finds the nodes agreeing, display checks wait for every node.
describe('display checks after a full check found the nodes disagreeing', () => {
  it('wait for every node every time, until a full check agrees again', async () => {
    fakeTimers();
    const fakes = { 'node-1.test': v2(ROOT_A), 'node-2.test': v2(ROOT_B) };
    freshFakeNodes(fakes);
    const ds = await import('../src/api/node-data-source');
    await expect(ds.getAgreeingNodesForWallet()).rejects.toMatchObject({ code: 'NODE_DISAGREEMENT' });
    for (const round of [1, 2]) {
      const openNode2 = hold((host) => host === 'node-2.test');
      let settled = false;
      const display = ds.getAgreeingNodesForDisplay().finally(() => {
        settled = true;
      }).catch((error) => error);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(settled, `round ${round}`).toBe(false);
      openNode2();
      await expect(display).resolves.toMatchObject({ code: 'NODE_DISAGREEMENT' });
      await vi.advanceTimersByTimeAsync(11_000);
    }
    // Node 2 catches up on the same root; a full check agrees, and the display check stops waiting after 1 s again.
    fakes['node-2.test'] = v2(ROOT_A);
    await expect(ds.getAgreeingNodesForWallet()).resolves.toMatchObject({ writesPaused: false });
    await vi.advanceTimersByTimeAsync(11_000);
    hold((host) => host === 'node-2.test');
    const display = ds.getAgreeingNodesForDisplay();
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await display).nodes.map((node) => node.url)).toEqual(['http://node-1.test']);
  });
});

// L2 (Fable review round 3, 2026-11-25): without a wallet or the status page open, no full check runs after the nodes
// agree again; the waiting display check itself ends the waiting when it finds every configured node agreeing.
describe('display checks once the nodes agree again, with no full check running', () => {
  it('stop waiting for the slow node, and the old disagreement warning goes', async () => {
    fakeTimers();
    const fakes = { 'node-1.test': v2(ROOT_A), 'node-2.test': v2(ROOT_B) };
    freshFakeNodes(fakes);
    const ds = await import('../src/api/node-data-source');
    await expect(ds.getAgreeingNodesForWallet()).rejects.toMatchObject({ code: 'NODE_DISAGREEMENT' });
    fakes['node-2.test'] = v2(ROOT_A);
    await expect(ds.getAgreeingNodesForDisplay()).resolves.toMatchObject({ configuredCount: 2 });
    expect(ds.getNodeWarnings()).toEqual([]);
    await vi.advanceTimersByTimeAsync(11_000);
    hold((host) => host === 'node-2.test');
    const display = ds.getAgreeingNodesForDisplay();
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await display).nodes.map((node) => node.url)).toEqual(['http://node-1.test']);
  });
});

// Round 4 of the Fable review (2026-11-25): a waiting display check that started before a later full check ended
// must not clear what that full check found.
describe('a waiting display check that ends after a newer full check', () => {
  it('leaves the newer full check\'s disagreement and the waiting in place', async () => {
    fakeTimers();
    const fakes: Record<string, Record<string, unknown>> = { 'node-1.test': v2(ROOT_A), 'node-2.test': v2(ROOT_B) };
    freshFakeNodes(fakes);
    const ds = await import('../src/api/node-data-source');
    await expect(ds.getAgreeingNodesForWallet()).rejects.toMatchObject({ code: 'NODE_DISAGREEMENT' });
    // The nodes agree at height 10 for a moment; a display check starts and node 2's digest is slow.
    fakes['node-2.test'] = v2(ROOT_A);
    await vi.advanceTimersByTimeAsync(11_000);
    const openOldDigest = hold((host, path) => host === 'node-2.test' && path === `/digests/${HEIGHT}`);
    const display = ds.getAgreeingNodesForDisplay();
    await vi.advanceTimersByTimeAsync(50);
    // A block arrives on which they differ; a full check runs and ends first.
    const next = HEIGHT + 1;
    fakes['node-1.test'] = { ...nodeAnswers(ROOT_A, { ruleVersion: 2, upgrade: CURRENT_V2, height: next }),
      [`/digests/${next}`]: { height: next, localRoot: ROOT_A, digests: [] } };
    fakes['node-2.test'] = { ...nodeAnswers(ROOT_A, { ruleVersion: 2, upgrade: CURRENT_V2, height: next }),
      [`/digests/${next}`]: { height: next, localRoot: ROOT_B, digests: [] },
      [`/digests/${HEIGHT}`]: { height: HEIGHT, localRoot: ROOT_A, digests: [] } };
    await expect(ds.getAgreeingNodesForWallet()).rejects.toMatchObject({ code: 'NODE_DISAGREEMENT' });
    openOldDigest();
    await expect(display).resolves.toMatchObject({ configuredCount: 2 });
    expect(ds.getNodeWarnings()).toContainEqual({ url: '', code: 'NODE_DISAGREEMENT' });
    // Still waiting for every node: a display check does not settle 1 s after node 1.
    await vi.advanceTimersByTimeAsync(11_000);
    const openNode2 = hold((host) => host === 'node-2.test');
    let settled = false;
    const waiting = ds.getAgreeingNodesForDisplay().finally(() => {
      settled = true;
    }).catch((error) => error);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(settled).toBe(false);
    openNode2();
    await waiting;
  });
});
