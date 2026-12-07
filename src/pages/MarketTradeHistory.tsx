import type { Translator } from './page-types';
import type { WalletHistoryEntry } from '../wallet/wallet-history';
import { CopyableSensitiveIdentifier } from '../components/CopyableSensitiveIdentifier';
import { explorerTxUrl } from '../format/explorer-tx-url';
import { ACTIVE_NETWORK } from '../node/network';
import {
  historyAmountText,
  historyBlockText,
  historyKindText,
  historyStatusText,
  optionalCountText,
} from '../format/wallet-history-text';

type MarketTradeHistoryProps = {
  t: Translator;
  locale: string;
  entries: readonly WalletHistoryEntry[];
  loading: boolean;
  failed: boolean;
  // Demo data: there is no wallet scan to read history from.
  unavailable: boolean;
};

const COLUMNS = ['block', 'type', 'lots', 'zsat', 'price', 'sats', 'status', 'txid'] as const;

function historyMessage(props: MarketTradeHistoryProps): string | null {
  if (props.unavailable) return props.t('history.demoNote');
  if (props.loading && props.entries.length === 0) return props.t('history.loading');
  if (props.failed) return props.t('history.failed');
  if (props.entries.length === 0) return props.t('history.empty');
  return null;
}

export function MarketTradeHistory(props: MarketTradeHistoryProps) {
  const { t, locale } = props;
  const message = historyMessage(props);
  return <section class="market-panel" role="tabpanel">
    <div class="market-panel-heading">
      <div><span class="eyebrow-muted">{t('history.eyebrow')}</span>
        <h2>{t('history.title')}</h2></div>
    </div>
    {message !== null
      ? <div class="market-empty" role="status"><p>{message}</p></div>
      : <div class="wallet-history-scroll">
        <table class="wallet-history-table">
          <thead><tr>
            {COLUMNS.map((column) => <th scope="col" key={column}>{t(`history.column.${column}`)}</th>)}
          </tr></thead>
          <tbody>
            {props.entries.map((entry) => <tr key={`${entry.kind}:${entry.txid}`}>
              <td class="mono">{historyBlockText(entry, t)}</td>
              <td>{historyKindText(entry, t)}</td>
              <td class="mono">{optionalCountText(entry.lotCount, locale, t)}</td>
              <td class="mono">{historyAmountText(entry, locale)}</td>
              <td class="mono">{optionalCountText(entry.unitPriceSats, locale, t)}</td>
              <td class="mono">{optionalCountText(entry.sats, locale, t)}</td>
              <td><span class="listing-status-tag">{historyStatusText(entry, t)}</span></td>
              <td><CopyableSensitiveIdentifier value={entry.txid} t={t}
                href={explorerTxUrl(entry.txid, ACTIVE_NETWORK)} copyFailedKey="transaction.txidCopyFailed" /></td>
            </tr>)}
          </tbody>
        </table>
      </div>}
  </section>;
}
