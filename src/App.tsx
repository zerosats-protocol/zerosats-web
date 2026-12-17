import { Suspense } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';
import { activeApi as api } from './api';
import { useTransactionFlow } from './wallet/use-transaction-flow';
import { translateMessage, type Locale } from './i18n';
import type { NetworkStage } from './node/snapshot-types';
import { deriveStage } from './node/phase';
import { isMintTabClosed } from './mint/mint-start';
import { WaitingHomePage } from './pages/WaitingHomePage';
import { ProtocolWarning } from './components/ProtocolWarning';
import type { Translator } from './pages/page-types';
import { useLocaleDictionary } from './i18n/use-locale-dictionary';
import { changeLocalePath } from './i18n/change-locale';
import {
  legacyWalletRedirect, localizedRoute, navigateToRoute, parseHashAnchor, routeMode, routeWithoutLocale,
} from './routing';
import { useRouteState } from './use-route-state';
import { loadLocaleFonts } from './fonts/load-locale-fonts';
import { IS_DEMO_BUILD } from './build-mode';
import { requestRegtestFeeRate, requestRegtestStatus, subscribeToRegtest } from './wallet/regtest-actions';
import type { RegtestStatus } from './wallet/regtest-client';
import { SiteFooter } from './components/SiteFooter';
import { DevControl, MobileNavigation } from './components/SiteNavigation';
import { SiteHeader } from './components/SiteHeader';
import { WalletLivenessNotice } from './components/WalletLivenessNotice';
import { UpgradeNotice } from './components/UpgradeNotice';
import { useNetworkSnapshot } from './use-network-snapshot';
import { isNodeDataSource } from './api/node-data-source';
import { needsNodeData } from './node/page-data-gate';
import {
  ClaimBenchPage, ClaimPage, DocsPage, HomePage, MarketPage, MintPage,
  NodePage, ReferralPage, SettingsPage, StatusPage, TransactionOverlays, TransferPage, TributePage, VoucherBuyPage,
} from './lazy-components';
export function App() {
  const { pathname, setPathname, locale, setLocale, routedLocale } = useRouteState();
  useLocaleDictionary(locale);
  const [regtest, setRegtest] = useState<RegtestStatus | null>(null);
  const [legacyWalletOpenCount, setLegacyWalletOpenCount] = useState(0);
  const [artifactHash, setArtifactHash] = useState(IS_DEMO_BUILD ? 'preview' : '…');
  const {
    snapshot,
    protocolWarning,
    waiting,
    hasNodeData,
    dataVersion,
    markDataChanged,
    refreshSnapshot,
    updateRegtestFeeRate,
    restoreMockFeeRate,
    changeStage,
    resetSnapshot,
  } = useNetworkSnapshot(Boolean(regtest?.connected));
  const {
    pendingTransaction,
    cancelPendingTransaction,
    transactionState,
    setTransactionState,
    refreshFullTransferQuote,
    startTransaction,
    requestTransaction,
    switchPendingTransferToSemi, mintWithoutReferral,
    retryReveal,
    localBuyTxid,
  } = useTransactionFlow(refreshSnapshot, snapshot.feeRateSatPerVb);
  const stage: NetworkStage = deriveStage(snapshot);
  useEffect(() => {
    if (!IS_DEMO_BUILD) return;
    let active = true;
    let removeMockControls = () => {};
    void import('./api/mock-dev-controls').then(({ installMockDevelopmentControls }) => {
      if (active) removeMockControls = installMockDevelopmentControls(api);
    }).catch((error: unknown) => {
      console.error('Unable to initialize mock development controls.', error);
    });
    return () => {
      active = false;
      removeMockControls();
    };
  }, []);
  const routeParts = pathname.split('/').filter(Boolean);
  const pageName = routeParts[1] ?? 'home';
  useEffect(() => {
    if (pageName !== 'wallet') return;
    const destination = legacyWalletRedirect(pathname);
    if (!destination) return;
    setLegacyWalletOpenCount((count) => count + 1);
    navigateToRoute(destination, true);
    setPathname(destination);
  }, [locale, pageName, setPathname]);
  const t: Translator = (key, values = {}) => translateMessage(locale, key, values);
  useEffect(() => {
    if (!routedLocale && pathname !== '/bench/claim') {
      navigateToRoute(localizedRoute(pathname, locale), true);
    }
    localStorage.setItem('zerosats.locale', locale);
    document.documentElement.lang = locale;
    document.documentElement.dataset.locale = locale;
  }, [locale, pathname, routedLocale]);
  useEffect(() => {
    loadLocaleFonts(locale);
  }, [locale]);
  useEffect(() => {
    if (IS_DEMO_BUILD) return;
    fetch('/build-hash.json')
      .then((response) => response.json())
      .then((manifest: { artifactHash: string }) => {
        if (/^[a-f0-9]{64}$/.test(manifest.artifactHash)) {
          setArtifactHash(manifest.artifactHash);
        }
      })
      .catch(() => setArtifactHash('unavailable'));
  }, []);
  useEffect(() => {
    const unsubscribe = subscribeToRegtest(setRegtest);
    if (import.meta.env.DEV) {
      void requestRegtestStatus().catch((error: unknown) => {
        console.warn('Unable to refresh regtest status.', error);
      });
    }
    return unsubscribe;
  }, []);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    if (!regtest?.connected) {
      restoreMockFeeRate();
      return;
    }
    let active = true;
    const refreshFeeRate = () => requestRegtestFeeRate()
      .then((feeRate) => {
        if (!active || !feeRate) return;
        updateRegtestFeeRate(feeRate.feeRateSatPerVb);
      })
      .catch((error: unknown) => {
        console.warn('Unable to refresh regtest fee rate; retaining the current snapshot rate.', error);
      });
    void refreshFeeRate();
    const timer = window.setInterval(refreshFeeRate, 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [regtest?.connected]);
  const navigate = (page: string) => {
    const destination = page === 'home' ? `/${locale}` : `/${locale}/${page}`;
    navigateToRoute(destination);
    setPathname(destination);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const changeLocale = (next: Locale) => {
    setLocale(next);
    const anchor = routeMode === 'hash' ? parseHashAnchor(location.hash) : location.hash.slice(1) || null;
    changeLocalePath(next, pathname, anchor);
  };
  if (ClaimBenchPage && pathname === '/bench/claim') return <Suspense fallback={null}><ClaimBenchPage /></Suspense>;
  const mintClosed = isMintTabClosed({
    nodesMode: isNodeDataSource, hasNodeData, stage, height: snapshot.height, closeHeight: snapshot.mintCloseHeight,
    soldShares: snapshot.mintedShares, totalShares: snapshot.totalShares,
  });
  // Every node waits for the mint start: the homepage draws the waiting state, not the sample snapshot.
  const waitingHome = isNodeDataSource && !hasNodeData && protocolWarning === 'NODE_WAITING_FOR_START'
    && waiting !== null && pageName === 'home';
  let page = waitingHome
    ? <WaitingHomePage api={api} dataVersion={dataVersion} locale={locale} t={t} snapshot={snapshot}
      onNavigate={navigate} waiting={waiting} />
    : <HomePage api={api} dataVersion={dataVersion} locale={locale}
      t={t} snapshot={snapshot} stage={stage} onNavigate={navigate} />;
  if (pageName === 'mint') {
    page = <MintPage
      locale={locale}
      t={t}
      snapshot={snapshot}
      stage={stage}
      nodeSyncing={protocolWarning === 'NODE_SYNCING'}
      onNavigate={navigate}
      onTransaction={requestTransaction}
    />;
  } else if (pageName === 'transfer') {
    page = <TransferPage
      api={api} dataVersion={dataVersion} locale={locale}
      t={t}
      snapshot={snapshot}
      stage={stage}
      onNavigate={navigate}
      onTransaction={requestTransaction}
    />;
  } else if (pageName === 'vouchers' && routeParts[2] === 'buy') {
    page = <VoucherBuyPage
      locale={locale}
      t={t}
      snapshot={snapshot}
      stage={stage}
      onNavigate={navigate}
      onTransaction={requestTransaction}
    />;
  } else if (pageName === 'claim') {
    page = <ClaimPage
      api={api}
      dataVersion={dataVersion}
      locale={locale}
      t={t}
      snapshot={snapshot}
      stage={stage}
      onNavigate={navigate}
      onTransaction={requestTransaction}
    />;
  } else if (pageName === 'market') {
    page = <MarketPage
      api={api} dataVersion={dataVersion} localBuyTxid={localBuyTxid}
      tradesView={routeParts[2] === 'history' ? 'history' : undefined}
      locale={locale} t={t} snapshot={snapshot} stage={stage}
      onNavigate={navigate}
      onTransaction={requestTransaction}
    />;
  } else if (pageName === 'docs') {
    page = <DocsPage
      locale={locale}
      t={t}
      snapshot={snapshot}
      stage={stage}
      onNavigate={navigate}
      onTransaction={requestTransaction}
      documentId={routeParts[2] ?? 'abstract'}
    />;
  } else if (pageName === 'settings') {
    page = <SettingsPage
      locale={locale}
      t={t}
      snapshot={snapshot}
      stage={stage}
      onNavigate={navigate}
      onTransaction={requestTransaction}
      onClear={resetSnapshot}
      onDivergencePauseChange={(active) => {
        if (!IS_DEMO_BUILD) return;
        void import('./api/mock-dev-controls').then(({ setMockDivergencePaused }) => {
          setMockDivergencePaused(active);
          markDataChanged();
        });
      }}
    />;
  } else if (pageName === 'referral') {
    page = <ReferralPage
      locale={locale}
      t={t}
      snapshot={snapshot}
      dataVersion={dataVersion}
      stage={stage}
      onNavigate={navigate}
      onTransaction={requestTransaction}
    />;
  } else if (pageName === 'node') {
    page = <NodePage
      api={api}
      locale={locale}
      t={t}
      snapshot={snapshot}
      dataVersion={dataVersion}
      stage={stage}
      onNavigate={navigate}
      onTransaction={requestTransaction}
    />;
  } else if (pageName === 'status') page = <StatusPage api={api} locale={locale} t={t} />;
  else if (pageName === 'tribute') page = <TributePage locale={locale} t={t} />;
  return <div class={`app-shell locale-${locale}`}>
    <SiteHeader mintClosed={mintClosed} api={api} dataVersion={dataVersion} locale={locale}
      pageName={pageName} pathname={pathname} legacyWalletOpenCount={legacyWalletOpenCount}
      onTransaction={requestTransaction} feeRateSatPerVb={snapshot.feeRateSatPerVb}
      height={!isNodeDataSource || hasNodeData ? snapshot.height : null}
      launchPhase={snapshot.launchPhase} t={t} onNavigate={navigate} onChangeLocale={changeLocale} />
    {IS_DEMO_BUILD && <DevControl stage={stage} t={t} onChangeStage={changeStage} />}
    <WalletLivenessNotice t={t} onReconnect={() => navigate('wallet')} />
    <UpgradeNotice snapshot={snapshot} dataVersion={dataVersion} locale={locale} t={t} />
    <main class="main-content" key={routeWithoutLocale(pathname)} data-stage={stage} data-locale={locale}
      aria-hidden={pendingTransaction ? 'true' : undefined}>
      {protocolWarning === 'CONNECTING' && <p class="inline-result" role="status">{t('network.connecting')}</p>}
      {protocolWarning && protocolWarning !== 'CONNECTING' && !waitingHome
        && <ProtocolWarning warning={protocolWarning} waitingTipHeight={waiting?.tipHeight ?? null} t={t} />}
      {(!isNodeDataSource || hasNodeData || !needsNodeData(pageName) || waitingHome)
        && <Suspense fallback={null}>{page}</Suspense>}
    </main>
    <Suspense fallback={null}><TransactionOverlays state={transactionState}
      pending={pendingTransaction?.summary ?? null} locale={locale} t={t}
      onCancel={() => void cancelPendingTransaction()} onConfirm={() => void startTransaction()}
      onRefreshQuote={() => {
        // The dialog refreshes an expired quote on its own: counted against the one automatic refresh (M2).
        if (pendingTransaction) void refreshFullTransferQuote(pendingTransaction.summary, true);
      }}
      onBuyVouchers={() => { void cancelPendingTransaction().then((cancelled) => {
        if (cancelled) navigate('vouchers/buy');
      }); }}
      onSwitchSemi={() => void switchPendingTransferToSemi()} onWithoutReferral={mintWithoutReferral}
      onRetryReveal={() => void retryReveal()}
      onDismissStatus={() => setTransactionState(null)} /></Suspense>
    <SiteFooter locale={locale} t={t} navigate={navigate} artifactHash={artifactHash}
      nodeOnline={protocolWarning === null && snapshot.node.online}
      waitingForStart={protocolWarning === 'NODE_WAITING_FOR_START'} />
    <MobileNavigation pageName={pageName} locale={locale} t={t} onNavigate={navigate} mintClosed={mintClosed} />
  </div>;
}
