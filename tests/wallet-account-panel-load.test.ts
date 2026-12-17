import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadWalletAccountPanel } from '../src/components/use-wallet-account-panel';

type PanelModule = Awaited<ReturnType<typeof loadWalletAccountPanel>>;
const loaded = { WalletAccountPanel: () => null } as unknown as PanelModule;

afterEach(() => { vi.useRealTimers(); });

describe('the wallet panel file', () => {
  it('is asked for again after a failure or a request that never answers, and once only after it loaded', async () => {
    const failing = vi.fn(() => Promise.reject(new Error('offline')));
    await expect(loadWalletAccountPanel(failing)).rejects.toThrow('offline');

    vi.useFakeTimers();
    const hanging = loadWalletAccountPanel(() => new Promise<PanelModule>(() => undefined));
    const refused = expect(hanging).rejects.toThrow('did not load in time');
    await vi.advanceTimersByTimeAsync(15_000);
    await refused;

    const load = vi.fn(() => Promise.resolve(loaded));
    await expect(loadWalletAccountPanel(load)).resolves.toBe(loaded);
    await expect(loadWalletAccountPanel(load)).resolves.toBe(loaded);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('stays out of the first page load: the header control imports neither it nor its history rows', () => {
    const control = readFileSync(new URL('../src/components/WalletAccountControl.tsx', import.meta.url), 'utf8');
    expect(control).not.toMatch(/from '\.\/(WalletAccountPanel|WalletRecentHistory)'/);
  });
});
