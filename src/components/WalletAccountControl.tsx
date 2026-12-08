import { useEffect, useRef, useState } from 'preact/hooks';
import type { ApiBalance, ApiRecentTransaction, TransactionSummary, ZsatApi } from '../api/types';
import type { Locale } from '../i18n';
import type { Translator } from '../pages/page-types';
import { formatSensitiveIdentifier } from '../format/sensitive-identifier';
import { formatWalletBalance } from '../pages/wallet-balance-display';
import { getWalletSession, subscribeToCurrentWalletValue } from '../wallet/wallet-connection-state';
import { accountBalanceText } from '../wallet/account-balance-text';
import { balanceAfterRead, useKeptBalanceExpiry, type BalanceRead } from '../wallet/use-node-balance';
import { Skeleton } from './Skeleton';
import { CopyTextButton } from './CopyTextButton';
import { WALLET_PANEL_HISTORY_ROWS, WalletRecentHistory } from './WalletRecentHistory';
import { useSelectedOwnReferralCode } from '../referral/use-selected-own-referral-code';
import { referralNeedsAttention } from '../referral/referral-attention';
import { isNodeDataSource } from '../api/node-data-source';
import { IS_DEMO_BUILD } from '../build-mode';
import { ACTIVE_NETWORK } from '../node/network';
import { routeWithoutLocale } from '../routing';
import { subscribeToWalletReconnect } from '../wallet/wallet-reconnect-request';
import { closeWalletPanelOnEscape, closeWalletPanelOnOutsidePointer } from './wallet-panel-events';
import {
  isWalletBalanceVisible, setWalletBalanceVisible, subscribeToCurrentWalletBalanceVisibility,
} from '../wallet/wallet-balance-visibility';

type Props = {
  api: ZsatApi;
  dataVersion: number;
  locale: Locale;
  t: Translator;
  onNavigate: (page: string) => void;
  pathname: string;
  legacyWalletOpenCount: number;
  onTransaction: (summary: TransactionSummary, onConfirmed?: () => void) => void;
  feeRateSatPerVb?: number | null;
};

export function WalletPanelAddress({ address, unavailable, t }: {
  address: string | null | undefined;
  unavailable: string;
  t: Translator;
}) {
  // Address and its small copy button share one line, like the referral code row.
  return <span class="wallet-address-line">
    <code title={address ?? undefined}>
      {address ? formatSensitiveIdentifier(address) : unavailable}
    </code>
    {address && <CopyTextButton value={address} t={t} />}
  </span>;
}

// The skeleton shows only while this wallet has no balance yet; a refresh keeps the last one on screen.
export function accountBalanceSkeleton(loading: boolean, balance: ApiBalance | null): boolean {
  return loading && balance === null;
}

export function walletPanelOpenAfterNavigation(
  event: 'route-change' | 'legacy-wallet-redirect' | 'connect-success',
  connected: boolean,
  routeUnchanged = true,
): boolean {
  return event !== 'route-change' && connected && routeUnchanged;
}

export function WalletAccountControl({ api, dataVersion, locale, t, onNavigate, pathname,
  legacyWalletOpenCount, onTransaction, feeRateSatPerVb }: Props) {
  const controlRef = useRef<HTMLDivElement>(null);
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const seenLegacyWalletOpenCount = useRef(legacyWalletOpenCount);
  const [session, setSession] = useState(getWalletSession);
  const [hadSession, setHadSession] = useState(() => getWalletSession() !== null);
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(isWalletBalanceVisible);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [btcSats, setBtcSats] = useState<bigint | null>(null);
  // Kept per wallet address across refreshes (balanceAfterRead, as useNodeBalance): M13 on 8ff9221, a hanging node made
  // every 15 s refresh show the skeleton again, so the panel showed no balance for minutes.
  const [balanceRead, setBalanceRead] = useState<BalanceRead | null>(null);
  useKeptBalanceExpiry(balanceRead, setBalanceRead);
  const [privateBalanceLoading, setPrivateBalanceLoading] = useState(false);
  const [zsatAddress, setZsatAddress] = useState<string | null>(null);
  const [recentTransactions, setRecentTransactions] = useState<ApiRecentTransaction[]>([]);

  // A language switch changes only the locale part of the path; it is not a move to another page.
  const page = routeWithoutLocale(pathname);
  useEffect(() => setOpen(walletPanelOpenAfterNavigation('route-change', !!session)), [page]);
  useEffect(() => {
    if (legacyWalletOpenCount === seenLegacyWalletOpenCount.current) return;
    seenLegacyWalletOpenCount.current = legacyWalletOpenCount;
    setOpen(walletPanelOpenAfterNavigation('legacy-wallet-redirect', !!getWalletSession()));
  }, [legacyWalletOpenCount]);
  // The listeners are registered once and read the open state through a ref, so a re-render can never leave a moment
  // without them (Escape pressed during a refresh was sometimes lost).
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    const onOutsideClick = (event: MouseEvent) => {
      if (openRef.current && controlRef.current) {
        closeWalletPanelOnOutsidePointer(event.target, controlRef.current, () => setOpen(false));
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (openRef.current) closeWalletPanelOnEscape(event.key, () => setOpen(false));
    };
    // Let navigation links handle their click before closing a panel outside the link.
    document.addEventListener('click', onOutsideClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('click', onOutsideClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => subscribeToCurrentWalletValue(getWalletSession, (nextSession) => {
    setSession(nextSession);
    setOpen(false);
    if (nextSession) setHadSession(true);
    setWalletBalanceVisible(false);
    setBtcSats(null);
    setBalanceRead(null);
    setPrivateBalanceLoading(false);
    setZsatAddress(null);
  }, (nextSession) => {
    setSession(nextSession);
    if (nextSession) setHadSession(true);
  }), []);
  useEffect(() => subscribeToCurrentWalletBalanceVisibility(setVisible), []);
  useEffect(() => {
    if (!open || !session) return;
    let active = true;
    if (session.kind === 'extension') {
      void import('../wallet/connect-wallet').then(({ getConnectedWalletAdapter }) =>
        getConnectedWalletAdapter()?.getBalance?.()
      ).then((balance) => {
        if (active) setBtcSats(balance?.totalSats ?? null);
      }).catch(() => {
        if (active) setBtcSats(null);
      });
      void import('../wallet/key-derivation').then(({ getActiveDerivedWallet }) => {
        if (active) setZsatAddress(getActiveDerivedWallet()?.address ?? null);
      });
    }
    if (session.kind !== 'regtest') {
      setPrivateBalanceLoading(true);
      const disagree = t('errors.nodesDisagree');
      const owner = session.bitcoinAddress ?? '';
      void api.getBalance().then((balance) => {
        if (active) {
          setBalanceRead((last) => balanceAfterRead(last, owner, { value: balance }));
          setPrivateBalanceLoading(false);
          setNotice((shown) => (shown === disagree ? '' : shown));
        }
      }).catch((error: unknown) => {
        if (active) {
          setBalanceRead((last) => balanceAfterRead(last, owner, { error }));
          setPrivateBalanceLoading(false);
          // The nodes answered with different note tree roots: the balance is withheld until they agree.
          if ((error as { code?: unknown } | null)?.code === 'NOTE_ROOT_NOT_AGREED') setNotice(disagree);
        }
      });
    }
    void api.getRecentTransactions().then((transactions) => {
      if (active) setRecentTransactions(transactions);
    }).catch(() => {
      if (active) {
        setRecentTransactions([]);
        setNotice(t('wallet.recentUnavailable'));
      }
    });
    return () => { active = false; };
  }, [api, dataVersion, open, session]);

  const connect = async () => {
    if (busy) return;
    const pathnameAtConnectStart = pathnameRef.current;
    setBusy(true);
    setNotice('');
    try {
      const { connectWallet } = await import('../wallet/connect-wallet');
      const result = await connectWallet({
        isDev: import.meta.env.DEV,
        isDemoBuild: IS_DEMO_BUILD,
        connectRegtest: () => import.meta.env.DEV
          ? import('../wallet/regtest-actions').then(({ requestRegtestConnect }) => requestRegtestConnect())
          : Promise.reject(new Error('Regtest connection is available only in development.')),
      });
      if (result.ok) {
        // connectWallet publishes the session before it resolves; open after that subscription closes the old panel.
        setOpen(walletPanelOpenAfterNavigation(
          'connect-success', !!getWalletSession(), pathnameRef.current === pathnameAtConnectStart,
        ));
      } else if (result.messageKey) {
        setNotice(t(result.messageKey, result.values));
      }
    } catch {
      setNotice(t('wallet.connectFailed'));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => subscribeToWalletReconnect(() => { void connect(); }), [busy]);
  const bitcoinAddress = session?.bitcoinAddress;
  const privateBalance = balanceRead?.address === (bitcoinAddress ?? '') ? balanceRead.value : null;
  const zsatAmount = privateBalance
    ? formatWalletBalance(privateBalance.availableZsat, privateBalance.availableAtomic, locale)
    : null;
  const pendingAmount = privateBalance
    ? formatWalletBalance(privateBalance.pendingZsat, privateBalance.pendingAtomic, locale)
    : null;
  const hiddenOrValue = (value: string | null) => !visible ? '••••••' : value ?? '—';
  // The referral entry is tagged when an identity still needs its payout address or a registration is waiting.
  const ownReferral = useSelectedOwnReferralCode(open && isNodeDataSource, dataVersion);
  const referralNeedsRegistration = referralNeedsAttention(ownReferral.selection);

  return <div class="wallet-account-control" ref={controlRef}>
    {!session ? <button class="wallet-account-trigger" type="button" disabled={busy}
      onClick={() => void connect()}>
        {busy ? t('wallet.accountConnecting') : t(hadSession ? 'wallet.reconnect' : 'wallet.connect')}
      </button>
      : <button class="wallet-account-trigger" type="button" aria-expanded={open}
        aria-controls="wallet-account-panel" onClick={() => setOpen(!open)}>
        {session.kind === 'demo' ? t('wallet.demoAccount')
          : bitcoinAddress ? formatSensitiveIdentifier(bitcoinAddress) : t('wallet.connected')}
      </button>}
    {notice && <p class="wallet-account-notice" role="alert">{notice}</p>}
    {session && open && <section id="wallet-account-panel" class="wallet-account-panel"
      aria-label={t('wallet.accountSummary')}>
      <div class="wallet-account-panel-head">
        <span>{t('wallet.accountSummary')} · {session.kind === 'demo'
          ? t('wallet.demoAccount') : t(`wallet.networkName.${ACTIVE_NETWORK}`)}</span>
        <button type="button" onClick={() => setWalletBalanceVisible(!visible)}>
          {visible ? t('wallet.hideBalance') : t('wallet.showBalance')}
        </button>
      </div>
      <div class="wallet-account-balances">
        <strong class="wallet-balance-main">{visible && accountBalanceSkeleton(privateBalanceLoading, privateBalance)
          ? <Skeleton width="10ch" height="1em" label={t('wallet.balance')} />
          : hiddenOrValue(zsatAmount === null ? null : `${zsatAmount} ZSAT`)}</strong>
        <div class="wallet-balance-sub">BTC {accountBalanceText(btcSats, visible, locale, 'sats')}</div>
      </div>
      <div class="wallet-account-addresses">
        <div class="wallet-address-row">
          <span class="wallet-address-label">{t('wallet.bitcoinAddress')}</span>
          <WalletPanelAddress address={bitcoinAddress} unavailable={t('wallet.addressUnavailable')} t={t} />
        </div>
        <div class="wallet-address-row">
          <span class="wallet-address-label">{t('wallet.myZsatAddress')}</span>
          <WalletPanelAddress address={zsatAddress} unavailable={t('wallet.addressUnavailable')} t={t} />
        </div>
      </div>
      <div class="wallet-account-holdings">
        <span>{t('wallet.pendingTitle')} {visible && privateBalanceLoading
          ? <Skeleton width="6ch" height="1em" label={t('wallet.pendingTitle')} />
          : hiddenOrValue(pendingAmount === null ? null : `${pendingAmount} ZSAT`)}</span>
        <span>{t('wallet.privacyVouchers')} {visible && privateBalanceLoading
          ? <Skeleton width="3ch" height="1em" label={t('wallet.privacyVouchers')} />
          : accountBalanceText(privateBalance?.voucherCount ?? null, visible, locale, '')}</span>
      </div>
      <div class="wallet-account-recent">
        {isNodeDataSource ? <WalletRecentHistory t={t} locale={locale} refreshKey={dataVersion} onViewAll={() => {
          setOpen(false);
          onNavigate('market/history');
        }} /> : <>
          <div class="wallet-account-row compact">
            <span>{t('wallet.recentTransactions')}</span>
            {recentTransactions.length === 0 && <span>{t('wallet.noRecentTransactions')}</span>}
          </div>
          {recentTransactions.slice(0, WALLET_PANEL_HISTORY_ROWS).map((transaction) => <div
            class="wallet-account-row compact" key={transaction.id}>
            <span>{t(`transaction.${transaction.kind}`)}</span>
            <span>{t('wallet.confirmedAt', { height: transaction.height })}</span>
          </div>)}
        </>}
      </div>
      <div class="wallet-account-footer">
        {(privateBalance?.pendingAtomic ?? privateBalance?.pendingZsat ?? 0n) > 0n &&
          <button class="wallet-account-details" type="button" onClick={() => {
            setOpen(false);
            onNavigate('claim');
          }}>{t('home.claim')} →</button>}
        <button class="wallet-account-details" type="button" onClick={() => {
          setOpen(false);
          onNavigate('transfer');
        }}>{t('home.ctaTransfer')} →</button>
        <button class="wallet-account-details" type="button" onClick={() => {
          setOpen(false);
          onNavigate('referral');
        }}>{t('nav.referral')} →{referralNeedsRegistration
          && <span class="wallet-account-tag">{t('wallet.referralNeedsRegistration')}</span>}</button>
        <button class="wallet-account-details" type="button" onClick={() => {
          void import('../wallet/connect-wallet').then(({ disconnectWallet }) => disconnectWallet());
          setOpen(false);
        }}>{t('wallet.disconnect')}</button>
      </div>
    </section>}
  </div>;
}
