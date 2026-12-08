import { useEffect, useRef, useState } from 'preact/hooks';
import { getAgreeingNodesForDisplay } from '../api/node-data-source';
import type { ExplorerBlockView, ExplorerBlocksView } from '../api/node-explorer-validation';
import type { NodeApiClient } from '../api/node-client';
import type { Translator } from '../pages/page-types';
import { formatTradePrice, readLastTrade, type LastTradeReader, type LastTradeState } from './last-trade';

function explorerReader(first: NodeApiClient, second: NodeApiClient | undefined): LastTradeReader {
  const block = (client: NodeApiClient) => async (height: number) =>
    await client.get(`/explorer/block/${height}`) as ExplorerBlockView;
  return {
    blocks: async (cursor, limit) => await first.get(`/explorer/blocks?limit=${limit}${cursor === null ? ''
      : `&cursor=${cursor}`}`) as ExplorerBlocksView,
    block: block(first),
    ...(second ? { confirmBlock: block(second) } : {}),
  };
}

// The newest valid BUY's price beside the reference price (last-trade.ts), read again when the chain grows. The
// agreeing nodes for display: the first answers, a second confirms the trade it found. Until a trade is found, or
// when none is in the blocks read, or a read fails, the page shows "—" and no error.
export function LastTradePrice({ t, locale, height, enabled }: { t: Translator; locale: string; height: number;
  enabled: boolean }) {
  const [state, setState] = useState<LastTradeState | null>(null);
  const stateRef = useRef<LastTradeState | null>(null);
  const reading = useRef(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  // One read at a time, each when the chain height changes; a read that confirmed nothing leaves the state as it was
  // (readLastTrade), so the next height reads those blocks again.
  useEffect(() => {
    if (!enabled || reading.current || (stateRef.current !== null && stateRef.current.tip >= height)) return;
    reading.current = true;
    void getAgreeingNodesForDisplay()
      .then(({ nodes }) => readLastTrade(explorerReader(nodes[0].client, nodes[1]?.client), stateRef.current))
      .then((next) => {
        stateRef.current = next;
        if (mounted.current) setState(next);
      }, () => undefined)
      .finally(() => { reading.current = false; });
  }, [enabled, height]);

  const trade = enabled ? state?.trade ?? null : null;
  return <small class="market-last-trade" title={trade?.txid}>
    {t('market.lastTrade.label')}: {trade === null ? '—' : t('market.lastTrade.value', {
      price: formatTradePrice(trade.priceHundredths, locale), height: trade.height.toLocaleString(locale) })}
  </small>;
}
