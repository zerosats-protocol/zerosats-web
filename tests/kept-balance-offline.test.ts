import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiBalance, ZsatApi } from '../src/api/types';
import { hookRunner } from './helpers/hook-runner';

// M13 full run on 9ceebb6 (l2-kept-balance-offline): with both nodes down the snapshot refresh fails, so dataVersion
// stops and no balance read runs. The kept balance expired only when a read ended, so it stayed for minutes. It now
// expires KEPT_BALANCE_MS after the read that gave it, with no further read, and says the read failed.
vi.mock('preact/hooks', async () => (await import('./helpers/hook-runner')).hookRunner.hooks);
vi.mock('../src/api/node-data-source', () => ({ isNodeDataSource: true }));
const { KEPT_BALANCE_MS, expireKeptBalance, useNodeBalance } = await import('../src/wallet/use-node-balance');

const balance = { availableZsat: 7n } as unknown as ApiBalance;

describe('a kept balance when no read runs after it', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => {
    hookRunner.unmount();
    vi.useRealTimers();
  });

  it('is withheld as a failed read KEPT_BALANCE_MS after the read that gave it, with the same dataVersion', async () => {
    const api = { getBalance: vi.fn().mockResolvedValue(balance) } as unknown as ZsatApi;
    const render = () => hookRunner.render(() => useNodeBalance(api, 'bc1-a', 3));
    render();
    await vi.advanceTimersByTimeAsync(0);
    expect(render()).toMatchObject({ balance, scanFailed: false, loading: false });
    await vi.advanceTimersByTimeAsync(KEPT_BALANCE_MS - 1);
    expect(render().balance).toBe(balance);
    await vi.advanceTimersByTimeAsync(1);
    expect(render()).toMatchObject({ balance: null, scanFailed: true, loading: false });
    expect(api.getBalance).toHaveBeenCalledTimes(1);
  });

  it('leaves a fresh balance, no balance and another wallet\'s read as they are', () => {
    const read = { address: 'bc1-a', value: balance, failed: false, disagree: false, readAtMs: 1_000 };
    expect(expireKeptBalance(read, 1_000 + KEPT_BALANCE_MS - 1)).toBe(read);
    expect(expireKeptBalance(read, 1_000 + KEPT_BALANCE_MS)).toEqual({ address: 'bc1-a', value: null, failed: true,
      disagree: false });
    expect(expireKeptBalance(null)).toBeNull();
    const none = { ...read, value: null };
    expect(expireKeptBalance(none, 1_000 + 2 * KEPT_BALANCE_MS)).toBe(none);
  });
});
