import type { Translator } from '../pages/page-types';
import type { WalletHistoryEntry } from '../wallet/wallet-history';
import { useWalletHistory } from '../wallet/use-wallet-history';
import {
  historyAmountText,
  historyBlockText,
  historyKindText,
  historyStatusText,
} from '../format/wallet-history-text';

// The wallet panel shows only the newest entries; "View all" opens the market History tab.
export const WALLET_PANEL_HISTORY_ROWS = 1;

type RowsProps = {
  t: Translator;
  locale: string;
  entries: readonly WalletHistoryEntry[];
  loading: boolean;
  failed: boolean;
  onViewAll?: () => void;
};

export function WalletRecentHistoryRows({ t, locale, entries, loading, failed, onViewAll }: RowsProps) {
  const newest = entries.slice(0, WALLET_PANEL_HISTORY_ROWS);
  const emptyText = loading ? t('history.loading') : failed ? t('history.failed') : t('wallet.noRecentTransactions');
  return <>
    <div class="wallet-account-row compact">
      <span>{t('wallet.recentTransactions')}</span>
      {newest.length === 0 && <span>{emptyText}</span>}
    </div>
    {newest.map((entry) => <div class="wallet-account-row compact" key={`${entry.kind}:${entry.txid}`}>
      <span>{t('history.summary', { kind: historyKindText(entry, t), amount: historyAmountText(entry, locale) })}</span>
      <span>{entry.status === 'pending'
        ? historyStatusText(entry, t)
        : t('history.summaryBlock', { height: historyBlockText(entry, t) })}</span>
    </div>)}
    {onViewAll && <button class="wallet-account-details" type="button" onClick={onViewAll}>
      {t('history.viewAll')} →</button>}
  </>;
}

export function WalletRecentHistory({ t, locale, refreshKey, onViewAll }: {
  t: Translator;
  locale: string;
  refreshKey: unknown;
  onViewAll?: () => void;
}) {
  const history = useWalletHistory(true, refreshKey);
  return <WalletRecentHistoryRows t={t} locale={locale} entries={history.entries} loading={history.loading}
    failed={history.failed} onViewAll={onViewAll} />;
}
