import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiNetworkStatus, ZsatApi } from '../src/api/types';
import { hookRunner } from './helpers/hook-runner';

// The home page reads only what it shows (Fable review 2026-12-10, L4 and L8): the network status only once the
// market is open (the first screen passes marketOpen), and the last trade only once its figure has been seen.
const nodes = vi.hoisted(() => ({ displayReads: 0, answer: 'never' as 'never' | 'fail' | 'no-trade' }));
vi.mock('preact/hooks', async () => (await import('./helpers/hook-runner')).hookRunner.hooks);
vi.mock('../src/api/node-data-source', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/api/node-data-source')>(),
  getAgreeingNodesForDisplay: () => {
    nodes.displayReads += 1;
    if (nodes.answer === 'fail') return Promise.reject(new Error('no node answered'));
    // One node whose recent blocks hold no trade.
    if (nodes.answer === 'no-trade') return Promise.resolve({ nodes: [{ client: { get: async () => ({
      height: 334_601, blocks: [] }) } }] });
    return new Promise(() => undefined);
  },
}));

const { useHomeNetworkStatus } = await import('../src/pages/home/home-readout');
const { useLastTrade, useLastTradeRead } = await import('../src/market/LastTradePrice');

describe('what the home page reads', () => {
  beforeEach(() => {
    hookRunner.unmount();
    nodes.displayReads = 0;
    nodes.answer = 'never';
  });

  it('asks for the network status only when told the market is open', async () => {
    const getNetworkStatus = vi.fn(async () => ({ marketPriceSatsPerZsat: 16 }) as ApiNetworkStatus);
    const api = { getNetworkStatus } as unknown as ZsatApi;
    expect(hookRunner.render(() => useHomeNetworkStatus(api, 7, false))).toEqual({ status: null, loading: false });
    hookRunner.render(() => useHomeNetworkStatus(api, 7, false));
    expect(getNetworkStatus).not.toHaveBeenCalled();
    hookRunner.render(() => useHomeNetworkStatus(api, 7, true));
    expect(getNetworkStatus).toHaveBeenCalledTimes(1);
  });

  it('reads the last trade only once its figure is in view', () => {
    expect(hookRunner.render(() => useLastTrade(false, 334_600))).toBeNull();
    hookRunner.render(() => useLastTrade(false, 334_601));
    expect(nodes.displayReads).toBe(0);
    hookRunner.render(() => useLastTrade(true, 334_601));
    expect(nodes.displayReads).toBe(1);
  });

  it('tells reading, no trade in the blocks looked back over, and a failed read apart', async () => {
    expect(hookRunner.render(() => useLastTradeRead(false, 334_601))).toEqual({ kind: 'reading' });
    expect(hookRunner.render(() => useLastTradeRead(true, 334_601))).toEqual({ kind: 'reading' });
    hookRunner.unmount();
    nodes.answer = 'no-trade';
    hookRunner.render(() => useLastTradeRead(true, 334_601));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(hookRunner.render(() => useLastTradeRead(true, 334_601))).toEqual({ kind: 'none' });
    hookRunner.unmount();
    nodes.answer = 'fail';
    hookRunner.render(() => useLastTradeRead(true, 334_601));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(hookRunner.render(() => useLastTradeRead(true, 334_601))).toEqual({ kind: 'failed' });
    expect(hookRunner.render(() => useLastTrade(true, 334_601))).toBeNull();
  });
});
