import { afterEach, describe, expect, it, vi } from 'vitest';

// The two market lot chunks are fetched once the page is idle (node builds only), so the trade page's first lot read
// does not wait for them; a failed prefetch is left to the reads to report.
const build = vi.hoisted(() => ({ dataSource: 'nodes', loaded: [] as string[] }));
vi.mock('../src/build-mode', () => ({ DATA_SOURCE: build.dataSource, IS_DEMO_BUILD: false,
  NODE_URLS: ['http://node-1.test'] }));
vi.mock('../src/api/node-market-lots', () => {
  build.loaded.push('lots');
  return {};
});
vi.mock('../src/api/node-market-lots-validation', () => {
  build.loaded.push('checks');
  return {};
});

async function prefetchWhenIdle(dataSource: string) {
  vi.resetModules();
  Object.assign(build, { dataSource, loaded: [] });
  let idle: () => void = () => undefined;
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => {
    idle = callback;
    return 1;
  });
  const { prefetchMarketLotChunks } = await import('../src/api/market-lots-loaders');
  prefetchMarketLotChunks();
  return { idle: () => idle() };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('prefetching the market lot code', () => {
  it('loads both chunks once the page is idle, not before', async () => {
    const { idle } = await prefetchWhenIdle('nodes');
    expect(build.loaded).toEqual([]);
    idle();
    await vi.waitFor(() => expect([...build.loaded].sort()).toEqual(['checks', 'lots']));
  });

  it('loads nothing in a build that does not read nodes', async () => {
    const { idle } = await prefetchWhenIdle('mock');
    idle();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(build.loaded).toEqual([]);
  });

  it('lets a chunk that does not load fail quietly, leaving the reads to report it', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    // vi.doMock replaces the module mock: one that loaded in an earlier test would otherwise be reused.
    vi.doMock('../src/api/node-market-lots', () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    });
    const { idle } = await prefetchWhenIdle('nodes');
    idle();
    await new Promise((resolve) => setTimeout(resolve, 10));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
