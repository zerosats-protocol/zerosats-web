import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Translator } from './page-types';
import { MarketTradeHistory } from './MarketTradeHistory';
import { useWalletHistory } from '../wallet/use-wallet-history';
import { isNodeDataSource } from '../api/node-data-source';

export type MarketTradesView = 'selling' | 'history';

const TRADES_VIEWS: readonly MarketTradesView[] = ['selling', 'history'];

// "My trades": the open listings (Selling) and the wallet's history. `requestedView` comes from the route, so the
// wallet panel's "View all" opens History.
export function MarketMyTrades({ t, locale, requestedView, walletConnected, dataVersion, selling }: {
  t: Translator;
  locale: string;
  requestedView: MarketTradesView;
  walletConnected: boolean;
  dataVersion: number;
  selling: ComponentChildren;
}) {
  const [view, setView] = useState<MarketTradesView>(requestedView);
  useEffect(() => setView(requestedView), [requestedView]);
  const history = useWalletHistory(isNodeDataSource && walletConnected && view === 'history', dataVersion);
  return <>
    <div class="market-subtabs" role="tablist" aria-label={t('market.tradesTabs')}>
      {TRADES_VIEWS.map((item) => <button
        type="button" role="tab" aria-selected={view === item} class={view === item ? 'active' : ''}
        onClick={() => setView(item)} key={item}>
        {t(`market.tradesTab.${item}`)}
      </button>)}
    </div>
    {view === 'selling' ? selling : <MarketTradeHistory t={t} locale={locale} entries={history.entries}
      loading={history.loading} failed={history.failed} unavailable={!isNodeDataSource} />}
  </>;
}
