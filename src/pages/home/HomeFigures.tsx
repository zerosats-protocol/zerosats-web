import { useEffect, useRef, useState } from 'preact/hooks';
import type { ApiNetworkStatus, ZsatApi } from '../../api';
import { isNodeDataSource } from '../../api/node-data-source';
import { formatAtomicZsat } from '../../market/format-atomic-zsat';
import { formatTradePrice } from '../../market/last-trade';
import { useLastTradeRead, type LastTradeRead } from '../../market/LastTradePrice';
import { ACTIVE_NETWORK } from '../../node/network';
import type { Translator } from '../page-types';
import { agreementText, useHomeNetworkStatus, type NodeAgreement } from './home-readout';

// The network in up to six figures, once the market is open. Every value comes from the nodes. A figure the node status
// does not carry at all (today the issued and burned totals) is left out rather than shown as a large dash; it appears
// by itself once the status carries it. A figure that could not be read this time stays empty (a dash), never a
// made-up number. The last trade keeps its place, empty, while it is read; when the blocks it looks back over hold no
// trade, or the read fails, its figure is left out too (CTO 12-10).
export type HomeFigure = { id: string; label: string; value: string | null; unit?: string; note?: string;
  accent?: boolean; warn?: boolean; reading?: boolean };

export type HomeFiguresInput = {
  status: ApiNetworkStatus | null;
  lastTrade: LastTradeRead;
  stakedNodeCount: number;
  agreement: NodeAgreement;
  height: number;
  locale: string;
  t: Translator;
};


export function homeFigures(input: HomeFiguresInput): HomeFigure[] {
  const { status, lastTrade, agreement, locale, t } = input;
  const wholeZsat = (valueAtomic: bigint | null | undefined) => (valueAtomic === null || valueAtomic === undefined
    ? null : formatAtomicZsat(valueAtomic.toString(), 0, locale));
  const price = status?.marketPriceSatsPerZsat ?? null;
  // Before the status arrives (or when it could not be read) every figure keeps its place, empty; once it is read, a
  // field it does not carry drops its figure.
  const carried = (field: unknown, figure: HomeFigure): HomeFigure[] => (status !== null
    && (field === null || field === undefined) ? [] : [figure]);
  const trade = lastTrade.kind === 'found' ? lastTrade.trade : null;
  const lastTradeFigures: HomeFigure[] = lastTrade.kind === 'none' || lastTrade.kind === 'failed' ? [] : [
    { id: 'last-trade', label: t('market.lastTrade.label'),
      value: trade === null ? null : formatTradePrice(trade.priceHundredths, locale), unit: 'sats/ZSAT',
      note: trade === null ? undefined : `${t('home.block')} ${trade.height.toLocaleString(locale)}`,
      reading: trade === null }];
  return [
    { id: 'price', label: t('home.figurePrice'), value: price === null ? null : price.toLocaleString(locale),
      unit: 'sats/ZSAT', accent: true },
    ...lastTradeFigures,
    ...carried(status?.issuedAtomic,
      { id: 'issued', label: t('home.figureIssued'), value: wholeZsat(status?.issuedAtomic), unit: 'ZSAT' }),
    ...carried(status?.cumulativeBurnAtomic,
      { id: 'burned', label: t('home.figureBurned'), value: wholeZsat(status?.cumulativeBurnAtomic), unit: 'ZSAT' }),
    { id: 'nodes', label: t('home.figureNodes'), value: input.stakedNodeCount.toLocaleString(locale),
      note: agreement === null ? undefined : agreementText(agreement, locale, t).value,
      warn: agreement === 'disagree' },
    { id: 'block', label: t('home.bitcoinBlockHeight'), value: input.height > 0
      ? input.height.toLocaleString(locale) : null, note: ACTIVE_NETWORK },
  ];
}

// True once the element has come into view: the last trade is read from the blocks only when someone scrolls here.
function useSeen(element: { current: HTMLElement | null }): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen || !element.current) return;
    const visibility = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setSeen(true);
    });
    visibility.observe(element.current);
    return () => visibility.disconnect();
  }, [seen]);
  return seen;
}

export function HomeFigures(props: { api: ZsatApi; dataVersion: number; locale: string; t: Translator;
  height: number; stakedNodeCount: number; agreement: NodeAgreement }) {
  const { locale, t } = props;
  const element = useRef<HTMLDListElement>(null);
  const seen = useSeen(element);
  const { status, loading } = useHomeNetworkStatus(props.api, props.dataVersion, true);
  const read = useLastTradeRead(isNodeDataSource && seen, props.height);
  // Without nodes (the demo data) the last trade is never read, so its figure is left out rather than kept empty.
  const lastTrade: LastTradeRead = isNodeDataSource ? read : { kind: 'none' };
  const figures = homeFigures({ status, lastTrade, stakedNodeCount: props.stakedNodeCount,
    agreement: props.agreement, height: props.height, locale, t });
  // The class tells the grid how many figures there are, so three to six all fill their rows.
  return <dl class={`home-figures is-count-${figures.length}`} aria-label={t('home.figuresLabel')} ref={element}>
    {figures.map((figure) => <div class={`home-figure${figure.accent ? ' is-accent' : ''}`} key={figure.id}>
      <dt>{figure.label}</dt>
      <dd>
        <strong>{(loading || figure.reading) && figure.value === null
          ? <span class="skeleton home-figure-skeleton" aria-hidden="true" /> : figure.value ?? '—'}</strong>
        {figure.value !== null && (figure.unit || figure.note)
          && <span class={`home-figure-note${figure.warn ? ' is-warn' : ''}`}>
          {[figure.unit, figure.note].filter(Boolean).join(' · ')}
        </span>}
      </dd>
    </div>)}
  </dl>;
}
