// The validator's browser wallet entry (builders, provers, finalize) pulls in Poseidon and snarkjs, so it loads on
// first use and never inside the single-file preview, which evaluates every dynamic import at page load.
const SINGLE_FILE_BUILD = import.meta.env?.VITE_ZSAT_ROUTER_MODE === 'hash';

export type WalletBrowser = typeof import('zerosats-validator/wallet-browser');

let walletBrowserPromise: Promise<WalletBrowser> | null = null;

export function loadWalletBrowser(): Promise<WalletBrowser> {
  if (SINGLE_FILE_BUILD) {
    return Promise.reject(new Error('Transaction building is not available in the single-file preview build.'));
  }
  walletBrowserPromise ??= import('zerosats-validator/wallet-browser').catch((error: unknown) => {
    walletBrowserPromise = null;
    throw error;
  });
  return walletBrowserPromise;
}

export function prefetchWalletBrowser(): void {
  if (SINGLE_FILE_BUILD) return;
  void loadWalletBrowser().catch(() => {
    console.warn('Unable to prefetch wallet code.');
  });
}

export function scheduleWalletBrowserPrefetch(): void {
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(prefetchWalletBrowser);
  } else {
    setTimeout(prefetchWalletBrowser, 2000);
  }
}
