import { afterEach, describe, expect, it, vi } from 'vitest';
import { nodeParamsView } from './helpers/node-params-view';
import recordedStatus from './fixtures/node-api-regtest/status.json';
import { CURRENT_V2 } from './helpers/two-node-fetch';
import type { ZsatApi } from '../src/api';

// Fable review 13, L-2: the /market/lots checks and the ladder's lot reads are loaded on first use. A tab opened before
// a deploy asks for file names the deploy removed, so the load fails. That is not the node failing: the read is not
// retried as a network error, the node is not marked offline, and the page asks for a reload.
const nodes = vi.hoisted(() => ({ urls: ['http://node-1.test', 'http://node-2.test'] }));
const load = vi.hoisted(() => ({ fails: false }));
vi.mock('../src/build-mode', () => ({ DATA_SOURCE: 'nodes', IS_DEMO_BUILD: false, NODE_URLS: nodes.urls }));
vi.mock('../src/api/node-market-lots-validation', async (importOriginal) => {
  if (load.fails) throw new TypeError('Failed to fetch dynamically imported module');
  return importOriginal();
});

const HEIGHT = 10;
const ROOT = 'ab'.repeat(32);
const answers: Record<string, unknown> = {
  '/nodes': [],
  '/status': { ...recordedStatus, network: 'regtest', height: HEIGHT, ruleVersion: 2, upgrade: CURRENT_V2 },
  '/params': nodeParamsView(),
  '/market/lots': { height: HEIGHT, total: 0, offset: 0, lots: [] },
  [`/digests/${HEIGHT}`]: { height: HEIGHT, localRoot: ROOT, digests: [] },
};

let requested: string[] = [];
async function answer(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(String(input));
  requested.push(url.pathname);
  return new Response(JSON.stringify(answers[url.pathname]));
}

function freshModules(checksFailToLoad: boolean) {
  vi.resetModules();
  load.fails = checksFailToLoad;
  requested = [];
  vi.stubGlobal('fetch', vi.fn(answer));
}

afterEach(() => {
  vi.unstubAllGlobals();
  nodes.urls = ['http://node-1.test', 'http://node-2.test'];
});

describe('a part of the site that does not load (L-2)', () => {
  it('fails a lot read with SITE_MODULE_UNAVAILABLE after one request, and leaves the node online', async () => {
    freshModules(true);
    const { NodeApiClient } = await import('../src/api/node-client');
    const fetcher = vi.fn(answer);
    const client = new NodeApiClient('http://node-1.test', { fetcher });
    await expect(client.marketLots()).rejects.toMatchObject({ code: 'SITE_MODULE_UNAVAILABLE' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(client.isOffline).toBe(false);
  });

  // One node: a module mock that failed to load once loads on the next import in vitest, unlike a browser.
  it('gives the ladder SITE_MODULE_UNAVAILABLE rather than MARKET_LOTS_UNAVAILABLE', async () => {
    nodes.urls = ['http://node-1.test'];
    freshModules(true);
    const { getNodeMarketLotsForDisplay } = await import('../src/api/node-market-lots');
    await expect(getNodeMarketLotsForDisplay()).rejects.toMatchObject({ code: 'SITE_MODULE_UNAVAILABLE' });
    expect(requested.filter((path) => path === '/market/lots')).toHaveLength(1);
  });

  it('reads the ladder as before once the checks load', async () => {
    freshModules(false);
    const { getNodeMarketLotsForDisplay } = await import('../src/api/node-market-lots');
    await expect(getNodeMarketLotsForDisplay()).resolves.toEqual({ lots: [], capped: false });
  });

  it('turns a failed load of the ladder module itself into SITE_MODULE_UNAVAILABLE', async () => {
    const { loadSiteModule } = await import('../src/api/node-client-errors');
    await expect(loadSiteModule(async () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    })).rejects.toMatchObject({ code: 'SITE_MODULE_UNAVAILABLE' });
    await expect(loadSiteModule(async () => 7)).resolves.toBe(7);
  });

  it('asks for a reload on the market page instead of naming a read failure', async () => {
    freshModules(false);
    const { NodeApiError } = await import('../src/api/node-client-errors');
    const { readMarketPageApiData } = await import('../src/market/market-page-api-data');
    const { marketApiReadErrorText } = await import('../src/market/use-market-page-data');
    const api = {
      getMarketLadder: async () => {
        throw new NodeApiError('SITE_MODULE_UNAVAILABLE', 'a part of the site could not be loaded');
      },
      getBalance: async () => null,
      getNetworkStatus: async () => null,
    } as unknown as ZsatApi;
    const read = await readMarketPageApiData(api, false, []);
    expect(read).toMatchObject({ openLots: null, openLotsReadErrorCode: 'SITE_MODULE_UNAVAILABLE' });
    const t = (key: string, values?: Record<string, string | number>) => `${key}${values ? JSON.stringify(values) : ''}`;
    expect(marketApiReadErrorText(t, 'SITE_MODULE_UNAVAILABLE')).toBe('errors.siteModuleUnavailable');
    expect(marketApiReadErrorText(t, 'MARKET_API_READ_FAILED'))
      .toBe('market.apiSnapshotUnavailable{"code":"MARKET_API_READ_FAILED"}');
  });

  it('keeps naming other ladder failures as a read failure', async () => {
    freshModules(false);
    const { readMarketPageApiData } = await import('../src/market/market-page-api-data');
    const api = {
      getMarketLadder: async () => {
        throw new Error('offline');
      },
      getBalance: async () => null,
      getNetworkStatus: async () => null,
    } as unknown as ZsatApi;
    await expect(readMarketPageApiData(api, false, [])).resolves.toMatchObject({ openLotsReadErrorCode: null });
  });
});
