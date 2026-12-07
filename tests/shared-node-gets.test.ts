import { describe, expect, it, vi } from 'vitest';
import { NodeApiClient } from '../src/api/node-client';
import { NodeApiError } from '../src/api/node-client-errors';
import { SharedNodeGets } from '../src/api/shared-node-gets';
import recordedStatus from './fixtures/node-api-regtest/status.json';
import { CURRENT_V2, ROOT_A, fakeNodes, freshFakeNodes, nodeAnswers } from './helpers/two-node-fetch';

const nodes = vi.hoisted(() => ({ urls: ['http://node-1.test', 'http://node-2.test'] }));
vi.mock('../src/build-mode', () => ({ DATA_SOURCE: 'nodes', IS_DEMO_BUILD: false, NODE_URLS: nodes.urls }));

// Fable review 2026-11-25, C5: a full check (the one transactions rely on) joined a /status request a display check
// had started, which was about to fail; the node was then left out of the full check, and a trade went to one node.
describe('a full check that joined a shared read', () => {
  it('asks once more with its own request when the shared one failed because the node did not answer', async () => {
    const gets = new SharedNodeGets();
    const start = vi.fn()
      .mockRejectedValueOnce(new NodeApiError('OFFLINE', 'node is offline'))
      .mockResolvedValueOnce('answer');
    const display = gets.get('/status', start).catch((error) => error.code);
    const full = gets.get('/status', start, { fullCheck: true });
    await expect(display).resolves.toBe('OFFLINE');
    await expect(full).resolves.toBe('answer');
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('does the same after a timeout or a 5xx answer, and only once', async () => {
    for (const failure of [new NodeApiError('TIMEOUT', 'timed out'), new NodeApiError('NODE_ERROR', 'down', 502)]) {
      const gets = new SharedNodeGets();
      const start = vi.fn().mockRejectedValue(failure);
      void gets.get('/status', start).catch(() => undefined);
      await expect(gets.get('/status', start, { fullCheck: true })).rejects.toBe(failure);
      expect(start).toHaveBeenCalledTimes(2);
    }
  });

  it('takes the node\'s own refusal as it is, and a display read never asks again', async () => {
    const refused = new NodeApiError('NOT_FOUND', 'no', 404);
    const gets = new SharedNodeGets();
    const start = vi.fn().mockRejectedValue(refused);
    void gets.get('/status', start).catch(() => undefined);
    await expect(gets.get('/status', start, { fullCheck: true })).rejects.toBe(refused);
    const offline = new NodeApiError('OFFLINE', 'node is offline');
    const failing = vi.fn().mockRejectedValue(offline);
    void gets.get('/params', failing).catch(() => undefined);
    await expect(gets.get('/params', failing)).rejects.toBe(offline);
    expect([start.mock.calls.length, failing.mock.calls.length]).toEqual([1, 1]);
  });

  it('through the node client: the display read fails, the full check joined to it gets the node\'s answer',
    async () => {
      let up = false;
      const fetcher = vi.fn(async () => {
        if (!up) {
          up = true;
          throw new TypeError('network down');
        }
        return new Response(JSON.stringify({ ...recordedStatus, network: 'regtest' }));
      });
      const client = new NodeApiClient('http://node-2.test', { fetcher, retryDelaysMs: [],
        firstContact: { timeoutMs: 1_000, retryDelaysMs: [] } });
      const [display, full] = await Promise.allSettled([client.status(), client.status({ fullCheck: true })]);
      expect(display).toMatchObject({ status: 'rejected', reason: { code: 'OFFLINE' } });
      expect(full).toMatchObject({ status: 'fulfilled', value: { network: 'regtest' } });
      expect(fetcher).toHaveBeenCalledTimes(2);
    });
});

describe('the full check in node-data-source', () => {
  it('keeps a node whose /status, started by a display check, failed while the full check waited on it (P7)',
    async () => {
      const v2 = nodeAnswers(ROOT_A, { ruleVersion: 2, upgrade: CURRENT_V2 });
      freshFakeNodes({ 'node-1.test': v2, 'node-2.test': v2 });
      // Node 2 drops the connection twice: both attempts of the display check's first request (500 ms apart).
      let node2Failures = 0;
      fakeNodes.failing = (host, path) => host === 'node-2.test' && path === '/status' && ++node2Failures <= 2;
      const ds = await import('../src/api/node-data-source');
      const display = ds.getAgreeingNodesForDisplay().catch(() => undefined);
      const agreed = await ds.getAgreeingNodesForWallet();
      await display;
      expect(node2Failures).toBe(3);
      expect(agreed.nodes.map((node) => node.url).sort()).toEqual(['http://node-1.test', 'http://node-2.test']);
      expect(agreed.answeredCount).toBe(2);
      vi.unstubAllGlobals();
    });
});

// N7 (Fable re-review 2026-11-25): the transaction path's market lots and status view, like the full check.
describe('the transaction path\'s market lots and status view reads', () => {
  it('ask once more on their own when the read they joined fails in transport', async () => {
    let failures = 0;
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      if (failures < 1) {
        failures += 1;
        throw new TypeError('network down');
      }
      const path = new URL(String(input)).pathname;
      return new Response(JSON.stringify(path === '/status-view' ? { height: 1 }
        : { height: 1, total: 0, offset: 0, lots: [] }));
    });
    const client = new NodeApiClient('http://node-2.test', { fetcher, retryDelaysMs: [],
      firstContact: { timeoutMs: 1_000, retryDelaysMs: [] } });
    const [display, transaction] = await Promise.allSettled([client.statusViewRaw(),
      client.statusViewRaw({ fullCheck: true })]);
    expect([display.status, transaction.status]).toEqual(['rejected', 'fulfilled']);
    failures = 0;
    const lots = await Promise.allSettled([client.marketLots({ limit: 500 }),
      client.marketLots({ limit: 500 }, { fullCheck: true })]);
    expect(lots.map((result) => result.status)).toEqual(['rejected', 'fulfilled']);
  });

  it('are made with the flag by agreedRawStatusView and getNodeMarketLots', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('src/wallet/tx-backend.ts', 'utf8')).toContain('node.statusViewRaw({ fullCheck: true })');
    expect(readFileSync('src/api/node-market-lots.ts', 'utf8'))
      .toContain('readAgreeingMarketLots((await getAgreeingNodesForWallet()).nodes, { fullCheck: true })');
  });
});
