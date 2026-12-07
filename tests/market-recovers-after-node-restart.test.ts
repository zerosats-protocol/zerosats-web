import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiMarketLot } from '../src/api/types';

// CTO, 11-23: right after node 1 restarted, the first market page load showed 16 sats/ZSAT as "0 ZSAT", 20 and 22 as
// "—" and no lots in the buy panel, until a manual reload. The node had not yet replayed every LIST nor restored its
// saved presignatures. This runs the market page's real hooks (useMarketPageData, then useBuyMarketLots, as
// MarketPage does) through a minimal hook runner, since unit tests have no DOM, to show that the page recovers by
// itself once the node serves them: the lot list, the price and presignature availability are read again on each
// snapshot refresh (dataVersion, every 15 s). That refresh is the page's one poll loop: none of them has a timer.
const runner = vi.hoisted(() => {
  const state = {
    slots: [] as unknown[],
    effectDeps: [] as (readonly unknown[] | undefined)[],
    cleanups: [] as ((() => void) | undefined)[],
    pending: [] as (() => void)[],
    index: 0,
  };
  const changed = (previous: readonly unknown[] | undefined, next: readonly unknown[] | undefined) => !previous
    || !next || previous.length !== next.length || previous.some((value, index) => !Object.is(value, next[index]));
  const resolve = (value: unknown, previous?: unknown) => (
    typeof value === 'function' ? (value as (previous: unknown) => unknown)(previous) : value);
  return {
    state,
    useState(initial: unknown) {
      const slot = state.index++;
      if (!(slot in state.slots)) state.slots[slot] = resolve(initial);
      return [state.slots[slot], (next: unknown) => { state.slots[slot] = resolve(next, state.slots[slot]); }];
    },
    useRef(initial: unknown) {
      const slot = state.index++;
      if (!(slot in state.slots)) state.slots[slot] = { current: initial };
      return state.slots[slot];
    },
    useEffect(effect: () => void | (() => void), deps?: readonly unknown[]) {
      const slot = state.index++;
      if (!changed(state.effectDeps[slot], deps)) return;
      state.effectDeps[slot] = deps;
      state.pending.push(() => {
        state.cleanups[slot]?.();
        state.cleanups[slot] = effect() ?? undefined;
      });
    },
    render<T>(hook: () => T): T {
      state.index = 0;
      const result = hook();
      state.pending.splice(0).forEach((run) => run());
      return result;
    },
    unmount() {
      state.cleanups.forEach((cleanup) => cleanup?.());
      Object.assign(state, { slots: [], effectDeps: [], cleanups: [], pending: [], index: 0 });
    },
  };
});

const LISTING_16 = '16'.repeat(32);
const LISTING_20 = '20'.repeat(32);
const LISTING_22 = '22'.repeat(32);
const ZSAT_100 = '10000000000';
const lot = (listingId: string, unitPriceSats: number): ApiMarketLot => ({ listingId, lotIndex: 0,
  valueAtomic: ZSAT_100, priceSats: String(unitPriceSats * 100), unitPriceSats, status: 'open', height: 330_000,
  txIndex: 1 });

// The restarted node: which lots it has replayed, and whether it has restored the 16 sats/ZSAT lot's presignature.
const node = vi.hoisted(() => ({ lots: [] as unknown[], presigRestored: false, ladderReads: 0, priceReads: 0,
  presigReads: 0 }));

vi.mock('preact/hooks', () => ({ useState: runner.useState, useRef: runner.useRef, useEffect: runner.useEffect }));
vi.mock('../src/api/node-data-source', () => ({
  isNodeDataSource: true,
  readNodeView: async () => {
    node.priceReads += 1;
    return { currentPrice: 16 };
  },
  getAgreeingNodesForDisplay: async () => ({ nodes: [{ client: {
    listingPresigs: async (revealTxid: string) => {
      node.presigReads += 1;
      return { revealTxid,
        presigs: node.presigRestored || revealTxid !== LISTING_16 ? [{ lotIndex: 0, psbt: 'cHNidP8=' }] : [] };
    },
  } }], configuredCount: 1 }),
}));
vi.mock('../src/market/market-page-api-data', () => ({
  readMarketPageApiData: async () => {
    node.ladderReads += 1;
    return { openLots: node.lots, openLotsCapped: false, ownListings: [], ownListingsReadFailed: false, balance: null,
      networkStatus: null };
  },
}));
vi.mock('../src/wallet/regtest-actions', () => ({
  requestRegtestMarket: async () => null,
  subscribeToRegtest: () => () => undefined,
}));
vi.mock('../src/wallet/wallet-connection-state', () => ({
  isWalletConnected: () => false,
  isWalletConnectionPending: () => false,
  subscribeToCurrentWalletConnection: () => () => undefined,
  subscribeToCurrentWalletConnectionPending: () => () => undefined,
}));

const { useMarketPageData } = await import('../src/market/use-market-page-data');
const { useBuyMarketLots } = await import('../src/market/use-buy-presign-availability');
const { mockSnapshots } = await import('../src/api/mock-snapshots');

const api = {} as never;

function marketPage(dataVersion: number) {
  return runner.render(() => {
    const state = useMarketPageData({ api, dataVersion, stage: 'market',
      snapshot: mockSnapshots.market, openingPrice: 16 });
    return useBuyMarketLots({ openLots: state.openLots, priceSatsPerZsat: 16,
      useRegtestMarket: state.useRegtestMarket, refreshVersion: dataVersion });
  });
}

// Renders until the reads it starts have answered: the lot list first, then the presignatures of its lots.
async function settle(dataVersion: number) {
  for (let pass = 0; pass < 2; pass += 1) {
    marketPage(dataVersion);
    await vi.advanceTimersByTimeAsync(0);
  }
  return marketPage(dataVersion);
}

describe('the market page after a node restart', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    Object.assign(node, { lots: [lot(LISTING_16, 16)], presigRestored: false, ladderReads: 0, priceReads: 0,
      presigReads: 0 });
  });
  afterEach(() => {
    runner.unmount();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('first shows what the restarted node serves: nothing to buy at 16, no lots at 20 and 22', async () => {
    const page = await settle(0);
    expect(page.lotsByPrice).toEqual({});
    expect(page.buyableLotsAtSelectedPrice).toEqual([]);
    expect(page.presignStatuses).toEqual({ [`${LISTING_16}:0`]: 'waiting' });
  });

  it('fills the ladder and the buy panel by itself once the node has caught up, without a reload', async () => {
    await settle(0);
    Object.assign(node, { lots: [lot(LISTING_16, 16), lot(LISTING_20, 20), lot(LISTING_22, 22)],
      presigRestored: true });
    // The next snapshot refresh (15 s later) bumps dataVersion: the lot list and the presignatures are read again.
    await vi.advanceTimersByTimeAsync(15_000);
    const page = await settle(1);
    expect(node.ladderReads).toBe(2);
    expect(page.lotsByPrice).toEqual({ 16: ZSAT_100, 20: ZSAT_100, 22: ZSAT_100 });
    expect(page.buyableLotsAtSelectedPrice.map((open) => open.listingId)).toEqual([LISTING_16]);
  });

  it('reads nothing again until the snapshot refresh: the page runs one poll loop', async () => {
    await settle(0);
    expect([node.ladderReads, node.priceReads, node.presigReads]).toEqual([1, 1, 1]);
    // A minute without a snapshot refresh: no timer of the market page reads the nodes.
    await vi.advanceTimersByTimeAsync(60_000);
    marketPage(0);
    expect([node.ladderReads, node.priceReads, node.presigReads]).toEqual([1, 1, 1]);
    expect(vi.getTimerCount()).toBe(0);
    await settle(1);
    expect([node.ladderReads, node.priceReads, node.presigReads]).toEqual([2, 2, 2]);
  });
});
