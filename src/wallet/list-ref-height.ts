import { loadWalletBrowser } from './wallet-browser-loader';

export async function listingRefHeight(statusView: Record<string, unknown>): Promise<number> {
  const walletBrowser = await loadWalletBrowser();
  return walletBrowser.listRefHeight(statusView as never);
}
