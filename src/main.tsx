import { render } from 'preact';
import { setWalletNetwork } from 'zerosats-validator/consensus/browser';
import { ACTIVE_NETWORK } from './node/network';
import { dropStaleNetworkCaches } from './node/network-fingerprint';
import { loadLocale, resolveInitialLocale } from './i18n';
import { App } from './App';
import { currentRoute, localizedRoute, navigateToRoute, routeWithoutLocale } from './routing';
import { prefetchMarketLotChunks } from './api/market-lots-loaders';
import './styles/main.css';
import './styles/docs.css';
import './styles/shell.css';
import './styles/market.css';
import './styles/panels.css';
import './styles/wallet.css';
import './styles/flow-upgrade.css';
import './styles/mint-status.css';
import './styles/node-list.css';
import './styles/home-hero.css';
import './styles/home-motion.css';
import './styles/refine.css';

// Blocked site data must not stop the app: the locale then comes from the path and the browser.
function storedLocale(): string | null {
  try {
    return localStorage.getItem('zerosats.locale');
  } catch {
    return null;
  }
}

async function startApplication(): Promise<void> {
  const initialLocale = resolveInitialLocale(
    window.location.pathname,
    storedLocale(),
    navigator.languages ?? [navigator.language],
  );
  try {
    await loadLocale('en');
  } catch {
    await loadLocale('en');
  }
  if (initialLocale !== 'en') {
    try {
      await loadLocale(initialLocale);
    } catch {
      console.warn('Initial language dictionary unavailable; using English.');
      navigateToRoute(localizedRoute(currentRoute(), 'en'), true);
    }
  }
  setWalletNetwork(ACTIVE_NETWORK);
  // Before anything reads the browser's saved wallet data: a reset chain must not see the old chain's entries.
  dropStaleNetworkCaches(ACTIVE_NETWORK);
  render(<App />, document.getElementById('app')!);
  prefetchMarketLotChunks();
  // The home page's particle ring is a separate file: start fetching it with the page, not after the first effect.
  if (routeWithoutLocale(currentRoute()) === '/') void import('./pages/home/hero-ring').catch(() => undefined);
}

void startApplication().catch((error: unknown) => {
  console.error('Unable to load the application language dictionaries.', error);
  const appRoot = document.getElementById('app');
  if (appRoot) appRoot.textContent = 'Unable to load the application. Please refresh the page.';
});
