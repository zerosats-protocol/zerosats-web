import type { ApiBalance, ApiRecentTransaction } from '../api/types';
import { isNodeDataSource } from '../api/node-data-source';
import { formatSensitiveIdentifier } from '../format/sensitive-identifier';
import type { Locale } from '../i18n';
import { ACTIVE_NETWORK } from '../node/network';
import type { Translator } from '../pages/page-types';
import { formatWalletBalance } from '../pages/wallet-balance-display';
import { referralNeedsAttention } from '../referral/referral-attention';
import { useSelectedOwnReferralCode } from '../referral/use-selected-own-referral-code';
import { accountBalanceText } from '../wallet/account-balance-text';
import { setWalletBalanceVisible } from '../wallet/wallet-balance-visibility';
import type { getWalletSession } from '../wallet/wallet-connection-state';
import { CopyTextButton } from './CopyTextButton';
import { MintShortfallNotices } from './MintShortfallNotices';
import { Skeleton } from './Skeleton';
import { WALLET_PANEL_HISTORY_ROWS, WalletRecentHistory } from './WalletRecentHistory';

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

type Props = {
  session: NonNullable<ReturnType<typeof getWalletSession>>;
  visible: boolean;
  btcSats: bigint | null;
  balance: ApiBalance | null;
  balanceLoading: boolean;
  zsatAddress: string | null;
  recentTransactions: readonly ApiRecentTransaction[];
  dataVersion: number;
  locale: Locale;
  t: Translator;
  // Before phase two, the entries of the pages that are not open yet are left out, with a line saying why.
  phaseTwoOpen: boolean;
  onNavigate: (page: string) => void;
  onClose: () => void;
};

// What the open wallet panel shows. A file of its own, outside the first page load (use-wallet-account-panel.ts); the
// reads behind it stay in WalletAccountControl.
export function WalletAccountPanel({ session, visible, btcSats, balance, balanceLoading, zsatAddress,
  recentTransactions, dataVersion, locale, t, phaseTwoOpen, onNavigate, onClose }: Props) {
  const bitcoinAddress = session.bitcoinAddress;
  const zsatAmount = balance ? formatWalletBalance(balance.availableZsat, balance.availableAtomic, locale) : null;
  const pendingAmount = balance ? formatWalletBalance(balance.pendingZsat, balance.pendingAtomic, locale) : null;
  const hiddenOrValue = (value: string | null) => !visible ? '••••••' : value ?? '—';
  // The referral entry is tagged when an identity still needs its payout address or a registration is waiting.
  const ownReferral = useSelectedOwnReferralCode(isNodeDataSource, dataVersion);
  const referralNeedsRegistration = referralNeedsAttention(ownReferral.selection);
  return <>
    <div class="wallet-account-panel-head">
      <span>{t('wallet.accountSummary')} · {session.kind === 'demo'
        ? t('wallet.demoAccount') : t(`wallet.networkName.${ACTIVE_NETWORK}`)}</span>
      <button type="button" onClick={() => setWalletBalanceVisible(!visible)}>
        {visible ? t('wallet.hideBalance') : t('wallet.showBalance')}
      </button>
    </div>
    <MintShortfallNotices dataVersion={dataVersion} locale={locale} t={t} />
    <div class="wallet-account-balances">
      <strong class="wallet-balance-main">{visible && accountBalanceSkeleton(balanceLoading, balance)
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
      <span>{t('wallet.pendingTitle')} {visible && balanceLoading
        ? <Skeleton width="6ch" height="1em" label={t('wallet.pendingTitle')} />
        : hiddenOrValue(pendingAmount === null ? null : `${pendingAmount} ZSAT`)}</span>
      <span>{t('wallet.privacyVouchers')} {visible && balanceLoading
        ? <Skeleton width="3ch" height="1em" label={t('wallet.privacyVouchers')} />
        : accountBalanceText(balance?.voucherCount ?? null, visible, locale, '')}</span>
    </div>
    <div class="wallet-account-recent">
      {isNodeDataSource ? <WalletRecentHistory t={t} locale={locale} refreshKey={dataVersion}
        onViewAll={phaseTwoOpen ? () => {
          onClose();
          onNavigate('market/history');
        } : undefined} /> : <>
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
      {phaseTwoOpen && (balance?.pendingAtomic ?? balance?.pendingZsat ?? 0n) > 0n &&
        <button class="wallet-account-details" type="button" onClick={() => {
          onClose();
          onNavigate('claim');
        }}>{t('home.claim')} →</button>}
      {phaseTwoOpen && <button class="wallet-account-details" type="button" onClick={() => {
        onClose();
        onNavigate('transfer');
      }}>{t('home.ctaTransfer')} →</button>}
      {!phaseTwoOpen && <p class="wallet-account-phase">{t('launchPhase.body')}</p>}
      <button class="wallet-account-details" type="button" onClick={() => {
        onClose();
        onNavigate('referral');
      }}>{t('nav.referral')} →{referralNeedsRegistration
        && <span class="wallet-account-tag">{t('wallet.referralNeedsRegistration')}</span>}</button>
      <button class="wallet-account-details" type="button" onClick={() => {
        void import('../wallet/connect-wallet').then(({ disconnectWallet }) => disconnectWallet());
        onClose();
      }}>{t('wallet.disconnect')}</button>
    </div>
  </>;
}
