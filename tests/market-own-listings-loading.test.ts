import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiListing } from '../src/api/types';

// My trades went back to "Loading your listings…" on every snapshot refresh (every 15 s), until the
// read behind it (ladder, balance, network status and the listings) answered. Only the first read for a wallet shows
// it; later refreshes replace the listings in the background, and another wallet starts over.
const page = vi.hoisted(() => ({
  connected: true,
  address: 'tb1p-first' as string | null,
  listeners: [] as ((connected: boolean) => void)[],
  reads: [] as { owner: string | null; resolve: (listings: ApiListing[]) => void }[],
}));

vi.mock('preact/hooks', async () => (await import('./helpers/hook-runner')).hookRunner.hooks);
vi.mock('../src/api/node-data-source', () => ({
  isNodeDataSource: true,
  readNodeView: async () => ({ currentPrice: 16 }),
}));
vi.mock('../src/market/market-page-api-data', () => ({
  readMarketPageApiData: () => new Promise((resolve) => {
    page.reads.push({ owner: page.address, resolve: (ownListings) => resolve({ openLots: [], openLotsCapped: false,
      ownListings, ownListingsReadFailed: false, balance: null, networkStatus: null }) });
  }),
}));
vi.mock('../src/wallet/regtest-actions', () => ({
  requestRegtestMarket: async () => null,
  subscribeToRegtest: () => () => undefined,
}));
vi.mock('../src/wallet/wallet-connection-state', () => ({
  isWalletConnected: () => page.connected,
  isWalletConnectionPending: () => false,
  getWalletSession: () => (page.connected ? { kind: 'extension', bitcoinAddress: page.address } : null),
  subscribeToCurrentWalletConnection: (listener: (connected: boolean) => void) => {
    page.listeners.push(listener);
    listener(page.connected);
    return () => undefined;
  },
  subscribeToCurrentWalletConnectionPending: () => () => undefined,
}));

const { hookRunner } = await import('./helpers/hook-runner');
const derivedWallet = await import('../src/wallet/derived-wallet-state');
const { useMarketPageData } = await import('../src/market/use-market-page-data');
const { mockSnapshots } = await import('../src/api/mock-snapshots');

const api = {} as never;
const listing = (id: string) => ({ id, status: 'open' }) as unknown as ApiListing;
const render = (dataVersion: number) => hookRunner.render(() => useMarketPageData({ api, dataVersion,
  stage: 'market', snapshot: mockSnapshots.market, openingPrice: 16 }));
async function answer(listings: ApiListing[]) {
  page.reads.at(-1)!.resolve(listings);
  await vi.advanceTimersByTimeAsync(0);
}

describe('My trades while the market page refreshes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    Object.assign(page, { connected: true, address: 'tb1p-first', listeners: [], reads: [] });
  });
  afterEach(() => {
    derivedWallet.clearActiveDerivedWallet();
    hookRunner.unmount();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('shows loading for the first read only, and keeps the listings while later refreshes read', async () => {
    expect(render(0).ownListingsLoading).toBe(true);
    await answer([listing('a')]);
    expect(render(0)).toMatchObject({ ownListingsLoading: false, ownListings: [listing('a')] });
    let shown = [listing('a')];
    for (const dataVersion of [1, 2, 3]) {
      const refreshing = render(dataVersion);
      expect(page.reads).toHaveLength(dataVersion + 1);
      expect(refreshing.ownListingsLoading).toBe(false);
      // While the refresh reads, the last answer stays on screen.
      expect(render(dataVersion)).toMatchObject({ ownListingsLoading: false, ownListings: shown });
      shown = [listing('a'), listing(`b${dataVersion}`)];
      await answer(shown);
    }
    expect(render(3).ownListings).toEqual([listing('a'), listing('b3')]);
  });

  it('starts over for another wallet: its loading line, and none of the first wallet\'s listings', async () => {
    render(0);
    await answer([listing('a')]);
    render(0);
    page.address = 'tb1p-second';
    page.listeners.forEach((listener) => listener(true));
    const switched = render(0);
    expect(switched.ownListingsLoading).toBe(false);
    const reading = render(0);
    expect(reading).toMatchObject({ ownListingsLoading: true, ownListings: [] });
    expect(page.reads.at(-1)!.owner).toBe('tb1p-second');
    await answer([listing('c')]);
    expect(render(0)).toMatchObject({ ownListingsLoading: false, ownListings: [listing('c')] });
    render(1);
    expect(render(1).ownListingsLoading).toBe(false);
  });

  // Fable tenth review L-3: the listings are read for the ZSAT identity (ownerPk), which can change under one address.
  it('starts over when the ZSAT identity changes under the same address', async () => {
    const identity = (ownerPk: string) => derivedWallet.setActiveDerivedWallet({ ownerPk } as never);
    identity('owner-1');
    render(0);
    await answer([listing('a')]);
    identity('owner-2');
    page.listeners.forEach((listener) => listener(true));
    render(0);
    expect(render(0)).toMatchObject({ ownListingsLoading: true, ownListings: [] });
    await answer([listing('d')]);
    expect(render(0)).toMatchObject({ ownListingsLoading: false, ownListings: [listing('d')] });
  });
});
