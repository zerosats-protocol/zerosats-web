import { beforeEach, describe, expect, it, vi } from 'vitest';

const validator = vi.hoisted(() => ({ imports: vi.fn(() => ({
  MINT_KEY_SCAN_GAP_LIMIT: 20,
  VOUCHER_KEY_SCAN_GAP_LIMIT: 20,
})) }));

vi.mock('zerosats-validator/wallet-browser', () => validator.imports());

describe('wallet browser prefetch', () => {
  beforeEach(() => {
    vi.resetModules();
    validator.imports.mockClear();
  });

  it('prefetches once and shares the pending import with scans', async () => {
    const { loadWalletBrowser, prefetchWalletBrowser } = await import('../src/wallet/wallet-browser-loader');
    prefetchWalletBrowser();
    prefetchWalletBrowser();
    const first = loadWalletBrowser();
    const second = loadWalletBrowser();

    expect(first).toBe(second);
    expect(await first).toMatchObject({ MINT_KEY_SCAN_GAP_LIMIT: 20, VOUCHER_KEY_SCAN_GAP_LIMIT: 20 });
    expect(validator.imports).toHaveBeenCalledTimes(1);
  });

  it('starts prefetch only after the idle fallback delay', async () => {
    const timeout = vi.spyOn(globalThis, 'setTimeout').mockImplementation(() => 1 as unknown as NodeJS.Timeout);
    try {
      const { prefetchWalletBrowser, scheduleWalletBrowserPrefetch } =
        await import('../src/wallet/wallet-browser-loader');
      scheduleWalletBrowserPrefetch();
      expect(timeout).toHaveBeenCalledExactlyOnceWith(prefetchWalletBrowser, 2000);
    } finally {
      timeout.mockRestore();
    }
  });
});
