import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nodeParamsView } from './helpers/node-params-view';
import { NodeApiClient } from '../src/api/node-client';
import recordedStatus from './fixtures/node-api-regtest/status.json';
import { CURRENT_V2 } from './helpers/two-node-fetch';

// 2026-11-25: the live market page sat on "Connecting to nodes…" for about 16 s. Its trace showed about ten
// copies of the same /status and /params round in flight at once; the nodes speak HTTP/1.1, so a browser runs six
// requests per node and queues the rest, and queued requests time out. Node 2 took 2 to 3.5 s a request.
const nodes = vi.hoisted(() => ({ urls: ['http://node-1.test', 'http://node-2.test'] }));
vi.mock('../src/build-mode', () => ({ DATA_SOURCE: 'nodes', IS_DEMO_BUILD: false, NODE_URLS: nodes.urls }));

const HEIGHT = 10;
const ROOT = 'ab'.repeat(32);
const answers: Record<string, unknown> = {
  '/nodes': [],
  // Nodes that report their rule state: only such a node starts the display check's grace period (node-pool.ts).
  '/status': { ...recordedStatus, network: 'regtest', height: HEIGHT, ruleVersion: 2, upgrade: CURRENT_V2 },
  '/params': nodeParamsView(),
  '/market/lots': { height: HEIGHT, total: 0, offset: 0, lots: [] },
  [`/digests/${HEIGHT}`]: { height: HEIGHT, localRoot: ROOT, digests: [] },
};

let requested: string[] = [];
// Requests matching a gate's host and path wait until it opens: a node that has not answered yet.
let gates: Array<{ matches: (host: string, path: string) => boolean; opened: Promise<void> }> = [];

function hold(matches: (host: string, path: string) => boolean): () => void {
  let open: () => void = () => undefined;
  gates.push({ matches, opened: new Promise<void>((resolve) => {
    open = resolve;
  }) });
  return open;
}

async function answer(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(String(input));
  requested.push(`${url.host} ${url.pathname}`);
  await Promise.all(gates.filter((gate) => gate.matches(url.host, url.pathname)).map((gate) => gate.opened));
  return new Response(JSON.stringify(answers[url.pathname]));
}

function countByPath(host?: string): Record<string, number> {
  return requested.filter((request) => host === undefined || request.startsWith(`${host} `))
    .reduce<Record<string, number>>((counts, request) => {
      const path = request.split(' ')[1];
      counts[path] = (counts[path] ?? 0) + 1;
      return counts;
    }, {});
}

function freshNodeReads() {
  vi.resetModules();
  requested = [];
  gates = [];
  vi.stubGlobal('fetch', vi.fn(answer));
}

describe('a node client asked for the same path twice at once', () => {
  it('sends one request and gives both callers its answer, then asks afresh once it has settled', async () => {
    const fetcher = vi.fn(answer);
    const client = new NodeApiClient('http://node-1.test', { fetcher });
    const [first, second] = await Promise.all([client.status(), client.status()]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect([first.height, second.height]).toEqual([HEIGHT, HEIGHT]);
    await client.status();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('keeps different paths apart and shares a failure only while it is in flight', async () => {
    const fetcher = vi.fn(answer);
    const client = new NodeApiClient('http://node-1.test', { fetcher });
    await Promise.all([client.status(), client.params()]);
    expect(fetcher).toHaveBeenCalledTimes(2);

    const failing = vi.fn(async () => new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'no' } }),
      { status: 404 }));
    const refusing = new NodeApiClient('http://node-1.test', { fetcher: failing, retryDelaysMs: [] });
    const both = await Promise.allSettled([refusing.status(), refusing.status()]);
    expect(both.map((result) => result.status)).toEqual(['rejected', 'rejected']);
    expect(failing).toHaveBeenCalledTimes(1);
    await expect(refusing.status()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(failing).toHaveBeenCalledTimes(2);
  });
});

describe('page reads while the nodes are checked', () => {
  beforeEach(freshNodeReads);
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('share one check: ten reads at once cost one /status, /params and /digests round on each node', async () => {
    const { readNodeView } = await import('../src/api/node-data-source');
    const views = await Promise.all(Array.from({ length: 10 }, () => readNodeView((client) => client.status())));
    expect(views.map((view) => view.height)).toEqual(Array(10).fill(HEIGHT));
    // Per node: /nodes once, /status and /params for the check, /digests once. One more /status: the read itself.
    expect(countByPath()).toEqual({ '/nodes': 2, '/status': 3, '/params': 2, [`/digests/${HEIGHT}`]: 2 });
  });

  it('for a transaction, join a check that is past its /status round instead of starting another', async () => {
    const { getAgreeingNodesForWallet } = await import('../src/api/node-data-source');
    const openDigests = hold((_host, path) => path.startsWith('/digests/'));
    const first = getAgreeingNodesForWallet();
    await vi.waitFor(() => expect(countByPath()[`/digests/${HEIGHT}`]).toBe(2));
    const second = getAgreeingNodesForWallet();
    openDigests();
    const [one, two] = await Promise.all([first, second]);
    expect(two).toEqual(one);
    expect(one.nodes.map((node) => node.url).sort()).toEqual(['http://node-1.test', 'http://node-2.test']);
    expect(countByPath()).toEqual({ '/nodes': 2, '/status': 2, '/params': 2, [`/digests/${HEIGHT}`]: 2 });
  });

  it('do not wait for node discovery: the configured nodes answer the first read meanwhile', async () => {
    const { readNodeView } = await import('../src/api/node-data-source');
    const answerNodes = hold((_host, path) => path === '/nodes');
    // No node has answered GET /nodes yet, and the read is already done.
    await expect(readNodeView((client) => client.status())).resolves.toMatchObject({ height: HEIGHT });
    expect(countByPath()).toEqual({ '/nodes': 2, '/status': 3, '/params': 2, [`/digests/${HEIGHT}`]: 2 });
    answerNodes();
  });

  it('for display, reuse a check for 10 s, then check again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-25T16:40:00Z'));
    const { readNodeView } = await import('../src/api/node-data-source');
    await readNodeView((client) => client.status());
    requested = [];
    vi.setSystemTime(new Date('2026-11-25T16:40:09.999Z'));
    await readNodeView((client) => client.marketLots());
    // The read alone: the check from 9.999 s ago still stands.
    expect(countByPath()).toEqual({ '/market/lots': 1 });
    requested = [];
    vi.setSystemTime(new Date('2026-11-25T16:40:10Z'));
    await readNodeView((client) => client.status());
    expect(countByPath()).toEqual({ '/status': 3, '/params': 2, [`/digests/${HEIGHT}`]: 2 });
  });
});

describe('a node that answers much later than the other', () => {
  beforeEach(freshNodeReads);
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('holds a display read up 1 s at most, then reads from the node that answered and marks the other slow',
    async () => {
      const { readNodeView, getNodeWarnings } = await import('../src/api/node-data-source');
      const answerNode2 = hold((host) => host === 'node-2.test');
      const startedAtMs = Date.now();
      await expect(readNodeView((client) => client.status())).resolves.toMatchObject({ height: HEIGHT });
      const waitedMs = Date.now() - startedAtMs;
      expect(waitedMs).toBeGreaterThanOrEqual(1_000);
      expect(waitedMs).toBeLessThan(2_000);
      expect(getNodeWarnings()).toEqual([{ url: 'http://node-2.test', code: 'NODE_SLOW' }]);
      // The read went to node 1. Node 2 was asked for /status and /params only, which are still pending.
      expect(countByPath('node-1.test')).toEqual({
        '/nodes': 1, '/status': 2, '/params': 1, [`/digests/${HEIGHT}`]: 1,
      });
      expect(countByPath('node-2.test')).toEqual({ '/nodes': 1, '/status': 1, '/params': 1 });
      answerNode2();
    });

  it('is still compared when it answers within 1 s, and the read goes to the node that answered first', async () => {
    const { readNodeView, getAgreeingNodesForDisplay, getNodeWarnings } = await import(
      '../src/api/node-data-source');
    const answerNode2 = hold((host) => host === 'node-2.test');
    setTimeout(answerNode2, 300);
    await readNodeView((client) => client.status());
    expect(getNodeWarnings()).toEqual([]);
    expect((await getAgreeingNodesForDisplay()).nodes.map((node) => node.url))
      .toEqual(['http://node-1.test', 'http://node-2.test']);
    expect(countByPath('node-1.test')['/status']).toBe(2);
    expect(countByPath('node-2.test')['/status']).toBe(1);
  });

  it('is waited for by a check for a transaction, which compares both nodes', async () => {
    const { getAgreeingNodesForWallet } = await import('../src/api/node-data-source');
    const answerNode2 = hold((host) => host === 'node-2.test');
    let settled = false;
    const agreement = getAgreeingNodesForWallet().finally(() => {
      settled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(settled).toBe(false);
    answerNode2();
    const { nodes: agreeing, answeredCount } = await agreement;
    expect(agreeing.map((node) => node.url).sort()).toEqual(['http://node-1.test', 'http://node-2.test']);
    expect(answeredCount).toBe(2);
  });

  it('is waited for by the market lots a transaction reads, not by the lots the ladder shows', async () => {
    const { getNodeMarketLots, getNodeMarketLotsForDisplay } = await import('../src/api/node-market-lots');
    const answerNode2 = hold((host) => host === 'node-2.test');
    let transactionLotsRead = false;
    const transactionLots = getNodeMarketLots().finally(() => {
      transactionLotsRead = true;
    });
    await expect(getNodeMarketLotsForDisplay()).resolves.toEqual({ lots: [], capped: false });
    expect(transactionLotsRead).toBe(false);
    answerNode2();
    await expect(transactionLots).resolves.toEqual([]);
    expect(countByPath('node-2.test')['/market/lots']).toBe(1);
  });
});

