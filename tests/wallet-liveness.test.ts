import { describe, expect, it, vi } from 'vitest';
import { OkxAdapter, UnisatAdapter } from '../src/wallet/adapters';
import {
  checkWalletLiveness,
  handleWalletLiveness,
  runWithWalletLiveness,
  WALLET_ACCOUNTS_TIMEOUT_MS,
  walletLiveness,
} from '../src/wallet/wallet-liveness';

const ADDRESS = 'tb1pExample';

describe('wallet liveness', () => {
  it('returns ok for the connected account', () => {
    expect(walletLiveness(ADDRESS, [ADDRESS])).toBe('ok');
  });

  it('returns locked when the account list is empty', () => {
    expect(walletLiveness(ADDRESS, [])).toBe('locked');
  });

  it('returns account-changed when the first account differs', () => {
    expect(walletLiveness(ADDRESS, ['tb1pOther'])).toBe('account-changed');
  });

  it('returns unknown when the account list is unavailable', () => {
    expect(walletLiveness(ADDRESS, null)).toBe('unknown');
  });

  it('continues to signing when the wallet is locked', async () => {
    const build = vi.fn(async function* () { yield 'built'; });
    const adapter = new UnisatAdapter({ requestAccounts: async () => [ADDRESS], getAccounts: async () => [] });
    const steps = [];
    for await (const step of runWithWalletLiveness(adapter, ADDRESS, build)) steps.push(step);
    expect(steps).toEqual(['built']);
    expect(build).toHaveBeenCalledTimes(1);
  });

  it('rejects an account change before invoking the transaction builder', async () => {
    const build = vi.fn(async function* () { yield 'built'; });
    const adapter = new UnisatAdapter({ requestAccounts: async () => [ADDRESS], getAccounts: async () => ['tb1pOther'] });
    await expect(async () => {
      for await (const _step of runWithWalletLiveness(adapter, ADDRESS, build)) {}
    }).rejects.toMatchObject({
      code: 'WALLET_ACCOUNT_CHANGED',
    });
    expect(build).not.toHaveBeenCalled();
  });

  it('treats an OKX wallet without account lookup as unknown', async () => {
    const adapter = new OkxAdapter({ connect: async () => [{ address: ADDRESS }] });
    await expect(checkWalletLiveness(ADDRESS, () => adapter.accounts())).resolves.toBe('unknown');
  });

  it('keeps wallet state when an accountsChanged event reports no account', async () => {
    let changed: ((accounts: string[]) => void) | undefined;
    const clear = vi.fn();
    const off = vi.fn();
    const adapter = new UnisatAdapter({
      requestAccounts: async () => [ADDRESS],
      on: (_event, listener) => { changed = listener; },
      off,
    });
    const unsubscribe = adapter.onAccountsChanged((accounts) => {
      handleWalletLiveness(walletLiveness(ADDRESS, accounts), clear);
    });
    changed?.([]);
    expect(clear).toHaveBeenCalledTimes(0);
    changed?.(['tb1pOther']);
    expect(clear).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(off).toHaveBeenCalledTimes(1);
  });

  it('keeps the connection when an account lookup throws', async () => {
    const readAccounts = vi.fn().mockRejectedValueOnce(new Error('locked')).mockResolvedValue([ADDRESS]);
    expect(await checkWalletLiveness(ADDRESS, readAccounts)).toBe('unknown');
    expect(await checkWalletLiveness(ADDRESS, readAccounts)).toBe('ok');
    expect(readAccounts).toHaveBeenCalledTimes(2);
  });

  it('treats a timed-out account lookup as unknown', async () => {
    vi.useFakeTimers();
    try {
      const pending = checkWalletLiveness(ADDRESS, () => new Promise<string[] | null>(() => {}));
      await vi.advanceTimersByTimeAsync(WALLET_ACCOUNTS_TIMEOUT_MS);
      expect(await pending).toBe('unknown');
    } finally {
      vi.useRealTimers();
    }
  });
});
