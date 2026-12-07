import type { WalletAdapter } from './adapters';

export type WalletLiveness = 'ok' | 'locked' | 'account-changed' | 'unknown';

// Wallet extension requests can stall indefinitely; keep the session and retry on a later check.
export const WALLET_ACCOUNTS_TIMEOUT_MS = 5_000;

async function readWalletAccounts(readAccounts: () => Promise<string[] | null>): Promise<string[] | null> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      readAccounts(),
      new Promise<null>((resolve) => {
        timeout = setTimeout(() => resolve(null), WALLET_ACCOUNTS_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function handleWalletLiveness(state: WalletLiveness, onDisconnected: () => void): void {
  if (state === 'account-changed') onDisconnected();
}

export function walletLiveness(connectedAddress: string, accounts: string[] | null): WalletLiveness {
  if (accounts === null) return 'unknown';
  if (accounts.length === 0) return 'locked';
  return accounts[0].toLowerCase() === connectedAddress.toLowerCase() ? 'ok' : 'account-changed';
}

export async function checkWalletLiveness(
  connectedAddress: string,
  readAccounts: () => Promise<string[] | null>,
): Promise<WalletLiveness> {
  const accounts = await readWalletAccounts(readAccounts);
  const state = walletLiveness(connectedAddress, accounts);
  if (state === 'account-changed') {
    throw Object.assign(new Error('The wallet account changed.'), { code: 'WALLET_ACCOUNT_CHANGED' });
  }
  return state;
}

export function monitorWalletLiveness(
  adapter: WalletAdapter,
  connectedAddress: string,
  onChange: (state: WalletLiveness) => void,
): () => void {
  let active = true;
  const check = () => {
    void readWalletAccounts(() => adapter.accounts?.() ?? Promise.resolve(null)).then((accounts) => {
      if (active) onChange(walletLiveness(connectedAddress, accounts));
    });
  };
  const removeAccountsListener = adapter.onAccountsChanged?.((accounts) => {
    if (active) onChange(walletLiveness(connectedAddress, accounts));
  }) ?? (() => {});
  const onFocus = () => check();
  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') check();
  };
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisibilityChange);
  check();
  return () => {
    active = false;
    removeAccountsListener();
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}

export async function requireWalletLiveness(adapter: WalletAdapter, connectedAddress: string): Promise<void> {
  await checkWalletLiveness(connectedAddress, () => adapter.accounts?.() ?? Promise.resolve(null));
}

export async function *runWithWalletLiveness<T>(
  adapter: WalletAdapter,
  connectedAddress: string,
  transaction: () => AsyncGenerator<T>,
): AsyncGenerator<T> {
  await requireWalletLiveness(adapter, connectedAddress);
  yield* transaction();
}
