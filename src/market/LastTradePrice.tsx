import { useEffect, useRef, useState } from 'preact/hooks';
import { getAgreeingNodesForDisplay } from '../api/node-data-source';
import type { ExplorerBlockView, ExplorerBlocksView } from '../api/node-explorer-validation';
import type { NodeApiClient } from '../api/node-client';
import type { Translator } from '../pages/page-types';
import {
  formatTradePrice, readLastTrade, type LastTrade, type LastTradeReader, type LastTradeState,
} from './last-trade';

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

// Where the read of the last trade stands: still reading (or not asked yet), read with no trade in the blocks it
// looks back over, failed, or found. A read that found a trade keeps it when a later read fails.
export type LastTradeRead = { kind: 'reading' } | { kind: 'none' } | { kind: 'failed' } | { kind: 'found';
  trade: LastTrade };

// The newest valid BUY found in the blocks (last-trade.ts), read again when the chain grows. The agreeing nodes for
// display: the first answers, a second confirms the trade it found. A read the second node did not confirm counts as
// still reading: the next block reads those blocks again.
export function useLastTradeRead(enabled: boolean, height: number): LastTradeRead {
  const [state, setState] = useState<LastTradeState | null>(null);
  const [failed, setFailed] = useState(false);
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
        if (!mounted.current) return;
        setState(next);
        setFailed(false);
      }, () => {
        if (mounted.current) setFailed(true);
      })
      .finally(() => { reading.current = false; });
  }, [enabled, height]);

  if (!enabled) return { kind: 'reading' };
  if (state?.trade) return { kind: 'found', trade: state.trade };
  if (state !== null) return { kind: 'none' };
  return failed ? { kind: 'failed' } : { kind: 'reading' };
}

// The trade alone, for the market page: null until one is found, when none is in the blocks read, or when a read
// fails; no error is shown.
export function useLastTrade(enabled: boolean, height: number): LastTradeState['trade'] {
  const read = useLastTradeRead(enabled, height);
  return read.kind === 'found' ? read.trade : null;
}

// The last trade's price beside the reference price on the market page; "—" until one is found.
export function LastTradePrice({ t, locale, height, enabled }: { t: Translator; locale: string; height: number;
  enabled: boolean }) {
  const trade = useLastTrade(enabled, height);
  return <small class="market-last-trade" title={trade?.txid}>
    {t('market.lastTrade.label')}: {trade === null ? '—' : t('market.lastTrade.value', {
      price: formatTradePrice(trade.priceHundredths, locale), height: trade.height.toLocaleString(locale) })}
  </small>;
}
