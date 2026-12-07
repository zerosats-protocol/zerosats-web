import { useEffect, useState } from 'preact/hooks';
import type { ApiRecentTransaction, ZsatApi } from '../api/types';
import type { Locale } from '../i18n';
import type { Translator } from '../pages/page-types';
import { formatWalletBalance } from '../pages/wallet-balance-display';
import { Skeleton } from './Skeleton';

interface WalletActivityProps {
  api: ZsatApi;
  dataVersion: number;
  locale: Locale;
  pendingZsat: bigint;
  loading?: boolean;
  pendingAtomic?: bigint;
  visible: boolean;
  pendingVoucherCount?: bigint;
  remainingBlocks: number | null;
  claimReady: boolean;
  t: Translator;
  onNavigate: (page: string) => void;
  onTransferVouchers: () => void;
}

export function WalletActivity({
  api,
  dataVersion,
  locale,
  pendingZsat,
  loading,
  pendingAtomic,
  visible,
  pendingVoucherCount,
  remainingBlocks,
  claimReady,
  t,
  onNavigate,
  onTransferVouchers,
}: WalletActivityProps) {
  const [transactions, setTransactions] = useState<ApiRecentTransaction[]>([]);
  // null: the count could not be read from the current wallet scan.
  const [voucherCount, setVoucherCount] = useState<bigint | null>(0n);
  const pendingDisplay = visible ? formatWalletBalance(pendingZsat, pendingAtomic, locale) : '••••••';
  const hasPendingZsat = (pendingAtomic ?? pendingZsat) > 0n;

  useEffect(() => {
    let active = true;
    void api.getRecentTransactions().then((recentTransactions) => {
      if (active) setTransactions(recentTransactions);
    });
    void api.getVoucherCount().then((count) => {
      if (active) setVoucherCount(count);
    }).catch(() => {
      if (active) setVoucherCount(null);
    });
    return () => { active = false; };
  }, [api, dataVersion]);

  return <>
    <section class="wallet-summary-card wallet-pending-card">
      <div class="wallet-metric-heading">
        <span class="eyebrow-muted">{t('wallet.pendingTitle')}</span>
        <strong>{loading && visible
          ? <Skeleton width="7ch" height="1em" label={t('wallet.pendingTitle')} />
          : `${pendingDisplay} ZSAT`}</strong>
      </div>
      <p>{claimReady
        ? t('wallet.claimReadyStatus', { amount: pendingDisplay })
        : remainingBlocks === null ? t('mint.startUnannounced')
          : t('wallet.claimAfterEnd', { blocks: remainingBlocks.toLocaleString(locale) })}</p>
      {visible && hasPendingZsat && pendingVoucherCount !== undefined && pendingVoucherCount > 0n && <p>
        {t('wallet.pendingVouchers', { count: pendingVoucherCount.toLocaleString(locale) })}
      </p>}
      {hasPendingZsat && (claimReady
        ? <button class="button button-primary button-wide" onClick={() => onNavigate('claim')}>
          {t('wallet.claimNow', { amount: pendingDisplay })}
        </button>
        : <button class="text-link" onClick={() => onNavigate('claim')}>
          {t('wallet.learnClaim')}
          <span aria-hidden="true">→</span>
        </button>)}
    </section>
    <section class="wallet-summary-card wallet-voucher-card">
      <div class="wallet-metric-heading">
        <span class="eyebrow-muted">{t('wallet.privacyVouchers')}</span>
        <strong>{loading && visible
          ? <Skeleton width="5ch" height="1em" label={t('wallet.privacyVouchers')} />
          : !visible ? '••••••' : voucherCount === null
            ? <Skeleton width="5ch" height="1em" label={t('wallet.privacyVouchers')} />
            : `${voucherCount.toLocaleString(locale)} ${t(
          voucherCount === 1n ? 'wallet.voucherUnitSingular' : 'wallet.voucherUnitPlural',
        )}`}</strong>
      </div>
      <div class="wallet-voucher-actions">
        <button class="text-link" onClick={onTransferVouchers}>
          {t('wallet.voucherTransferOpen')}<span aria-hidden="true">→</span>
        </button>
        <button class="text-link" onClick={() => onNavigate('vouchers/buy')}>
          {t('wallet.voucherBuyOpen')}<span aria-hidden="true">→</span>
        </button>
      </div>
    </section>
    <section class="wallet-summary-card" aria-labelledby="recent-transactions-title">
      <h2 id="recent-transactions-title">{t('wallet.recentTransactions')}</h2>
      {transactions.length === 0
        ? <p>{t('wallet.noRecentTransactions')}</p>
        : <ul class="wallet-recent-list">
          {transactions.map((transaction) => <li key={transaction.id}>
            <span>{t(`transaction.${transaction.kind}`)}</span>
            <span>{t('wallet.confirmedAt', { height: transaction.height })}</span>
          </li>)}
        </ul>}
    </section>
  </>;
}
