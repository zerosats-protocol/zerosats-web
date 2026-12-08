import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';
import type { NodeSnapshot } from '../node/snapshot-types';
import { getMarketOpeningProgress } from '../node/phase';
import { PremarketGate } from '../components/PremarketGate';
import { prevTick } from '../market/quotes';
import {
  formatBurnPercent,
  getPriceDownAllowanceMessage,
  getMarketBurnBpsAtPrice,
  getNextPriceEvaluationHeight,
} from '../market/price-view';
import { MAX_LISTING_BURN_BPS } from 'zerosats-validator/consensus/browser';
import type { RegtestMarketSnapshot } from '../wallet/regtest-client';
import type { Translator } from './page-types';
import { MarketPriceRule } from './MarketPriceRule';
import { LastTradePrice } from '../market/LastTradePrice';
import { isNodeDataSource } from '../api/node-data-source';
import { ladderDepthSteps } from '../market/ladder-depth';
import { MAX_DISPLAYED_LOTS } from '../api/node-market-lot-pages';

type MarketPriceLadderProps = {
  locale: string;
  t: Translator;
  snapshot: NodeSnapshot;
  marketData: RegtestMarketSnapshot | null;
  priceDownTicksRemaining?: number;
  nextPriceDownAllowedHeight?: number;
  hasReplay: boolean;
  // The open lots have been read: a price without lots is then empty (0), not unknown (—).
  lotsRead: boolean;
  // The nodes hold more lots than the page reads: higher prices may hold more ZSAT than shown.
  lotsCapped?: boolean;
  isRegtest: boolean;
  marketOpen: boolean;
  currentPrice: number | null;
  selectedPrice: number;
  gateNodes: number | null;
  tickRows: number[];
  lotsByPrice: Record<string, string>;
  listedLotsByPrice: Record<string, string>;
  tradingLotsByPrice: Record<string, string>;
  direction: 'up' | 'down';
  // A page of higher prices follows the rows shown (in the downward view: the current price's page).
  canShowHigher?: boolean;
  timeoutBlocks: number;
  onSelectList: (priceSatsPerZsat: number) => void;
  onSelectBuy: (priceSatsPerZsat: number) => void;
  onChangeDirection: (direction: 'up' | 'down') => void;
};

export function MarketPriceLadder(props: MarketPriceLadderProps) {
  const { t, snapshot, marketData, hasReplay, isRegtest, marketOpen, currentPrice, gateNodes } = props;
  const gate = getMarketOpeningProgress(snapshot);
  const priceDownAllowanceMessage = getPriceDownAllowanceMessage(
    t,
    props.priceDownTicksRemaining,
    props.nextPriceDownAllowedHeight,
  );
  const depthSteps = ladderDepthSteps(props.tickRows, props.lotsByPrice);

  return <>
    <section class="market-summary">
      <div class="market-summary-item">
        <span>{t('market.referencePrice')}</span>
        <strong class={`market-current-price mono${currentPrice === null ? ' is-unavailable' : ''}`}>
          {currentPrice === null
            ? t('market.referenceUnavailable')
            : `${currentPrice.toLocaleString()} sats/ZSAT`}
        </strong>
        <small>
          {currentPrice === null
            ? t('market.referenceUnavailable')
            : t('market.chainHeight', {
              height: (marketData?.height ?? snapshot.height).toLocaleString(),
            })}
        </small>
        <LastTradePrice t={t} locale={props.locale} height={marketData?.height ?? snapshot.height}
          enabled={isNodeDataSource && !isRegtest && marketOpen} />
        {currentPrice !== null && priceDownAllowanceMessage && <small>{priceDownAllowanceMessage}</small>}
        <small>{t('market.ladder.burnRule', { percent: formatBurnPercent(MAX_LISTING_BURN_BPS) })}</small>
      </div>
      <div class="market-summary-item">
        <span>{t('market.networkGate')}</span>
        <strong class="mono">{marketOpen ? t('market.gateOpen') : gateNodes === null
          ? t('market.gateProgress', { count: '—', required: gate.nodeThreshold })
          : t('market.gateProgress', { count: gateNodes, required: gate.nodeThreshold })}</strong>
        {!marketOpen && <small>
          {t('market.chainHeight', {
            height: (marketData?.height ?? snapshot.height).toLocaleString(),
          })}
        </small>}
      </div>
      <div class="market-summary-item">
        <span>{t('market.ladder.nextEvaluation')}</span>
        <strong class="mono">
          {marketData?.nextEvaluationHeight
            ? t('market.chainHeight', { height: marketData.nextEvaluationHeight })
            : currentPrice !== null
              ? t('market.chainHeight', { height: getNextPriceEvaluationHeight(snapshot.height) })
              : '—'}
        </strong>
        <small>
          {marketData?.timeoutPriceDropHeight && currentPrice !== null
            ? t('market.ladder.timeout', {
              height: marketData.timeoutPriceDropHeight,
              price: prevTick(currentPrice) ?? currentPrice,
              blocks: props.timeoutBlocks,
            })
            : t('market.ladder.timeoutUnavailable')}
        </small>
      </div>
      {/* A row of its own across the summary: in one column at 768 px its paragraphs had 192 px (check:orphans). */}
      <MarketPriceRule t={t} locale={props.locale} />
    </section>

    {isRegtest && marketData?.referralDemo && <section class="market-gate" aria-labelledby="regtest-referral-demo">
      <span class="eyebrow-muted">{t('market.referralDemo.eyebrow')}</span>
      <h2 id="regtest-referral-demo">{t('market.referralDemo.title')}</h2>
      <p class="market-note">{t('market.referralDemo.root', { root: marketData.referralDemo.stateRoot })}</p>
      <ul>
        <li>{t('market.referralDemo.mint')} <code title={marketData.referralDemo.referrerMintTxid}>
          {shortTxid(marketData.referralDemo.referrerMintTxid)}</code></li>
        <li>{t('market.referralDemo.claim')} <code title={marketData.referralDemo.registrationClaimTxid}>
          {shortTxid(marketData.referralDemo.registrationClaimTxid)}</code></li>
        <li>{t('market.referralDemo.buy', { amount: BigInt(marketData.referralDemo.referrerPayoutSats)
          .toLocaleString(props.locale) })} <code title={marketData.referralDemo.referrerBuyTxid}>
          {shortTxid(marketData.referralDemo.referrerBuyTxid)}</code></li>
      </ul>
    </section>}

    {!marketOpen && <section class="market-gate" role="status">
      <span class="eyebrow-muted">{t('market.premarket')}</span>
      <PremarketGate snapshot={snapshot} t={t} locale={props.locale} />
    </section>}

    {marketOpen && currentPrice !== null && <section class="market-ladder-panel">
      <div class="market-ladder-heading">
        <div>
          <span class="eyebrow-muted">{t('market.ladder.eyebrow')}</span>
          <h2>{t('market.ladder.title')}</h2>
        </div>
        <span class="market-height mono">
          {t('market.chainHeight', {
            height: (marketData?.height ?? snapshot.height).toLocaleString(),
          })}
        </span>
      </div>
      {showMarketLadderExampleNotice(hasReplay, isRegtest, isNodeDataSource)
        && <p class="market-note">{t(isRegtest
        ? 'market.ladder.noLiveIndex' : 'market.ladder.exampleData')}</p>}
      {props.lotsCapped && <p class="market-note">
        {t('market.ladder.lotsCapped', { count: MAX_DISPLAYED_LOTS.toLocaleString(props.locale) })}</p>}
      {/* Prices run from low to high, so the way to lower prices sits above the table and to higher ones below. */}
      {props.direction === 'up' && <div class="market-ladder-paging market-ladder-paging-top">
        <button onClick={() => props.onChangeDirection('down')}>{t('market.ladder.lower')}</button>
      </div>}
      <div class="market-ladder-scroll">
        <table class="market-ladder">
          <thead>
            <tr>
              <th>{t('market.ladder.price')}</th>
              <th>{t('market.ladder.available')}</th>
              <th>{t('market.ladder.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {props.tickRows.map((tick) => <MarketLadderRow
              key={tick}
              tick={tick}
              currentPrice={currentPrice}
              selectedPrice={props.selectedPrice}
              marketOpen={marketOpen}
              lotsRead={props.lotsRead}
              atomicValue={props.lotsByPrice[String(tick)]}
              depthStep={depthSteps[String(tick)] ?? 0}
              listedAtomicValue={props.listedLotsByPrice[String(tick)]}
              tradingAtomicValue={props.tradingLotsByPrice[String(tick)]}
              burnBps={marketData?.burnBpsAtPrice?.[String(tick)]
                ?? getMarketBurnBpsAtPrice(currentPrice, tick)}
              t={t}
              onSelectList={props.onSelectList}
              onSelectBuy={props.onSelectBuy}
            />)}
          </tbody>
        </table>
      </div>
      {(props.direction === 'down' || props.canShowHigher) && <div class="market-ladder-paging">
        <button onClick={() => props.onChangeDirection('up')}>{t('market.ladder.higher')}</button>
      </div>}
    </section>}
  </>;
}

export function showMarketLadderExampleNotice(
  hasReplay: boolean,
  isRegtest: boolean,
  nodesMode: boolean,
): boolean {
  return !hasReplay && (isRegtest || !nodesMode);
}

function shortTxid(txid: string): string {
  return `${txid.slice(0, 12)}…${txid.slice(-8)}`;
}

type MarketLadderRowProps = {
  tick: number;
  currentPrice: number;
  selectedPrice: number;
  marketOpen: boolean;
  lotsRead: boolean;
  atomicValue?: string;
  depthStep: number;
  listedAtomicValue?: string;
  tradingAtomicValue?: string;
  burnBps: number;
  t: Translator;
  onSelectList: (priceSatsPerZsat: number) => void;
  onSelectBuy: (priceSatsPerZsat: number) => void;
};

// A row's "available ZSAT", the same way on every row (CTO 2026-11-26: the selected row showed 0 and the others — on
// the same empty market): 0 for a price without lots once the lots are read, — while they are not.
export function availableZsatText(atomicValue: string | undefined, lotsRead: boolean): string {
  if (atomicValue) return (BigInt(atomicValue) / ATOMIC_PER_ZSAT).toLocaleString();
  return lotsRead ? '0' : '—';
}

function MarketLadderRow(props: MarketLadderRowProps) {
  const { tick, currentPrice, marketOpen, lotsRead, atomicValue, burnBps, t } = props;
  const availableZsat = availableZsatText(atomicValue, lotsRead);
  const hasLots = Boolean(props.listedAtomicValue && BigInt(props.listedAtomicValue) > 0n);
  const tradingZsat = props.tradingAtomicValue
    ? (BigInt(props.tradingAtomicValue) / ATOMIC_PER_ZSAT).toLocaleString()
    : null;

  const rowClass = [tick === props.selectedPrice && 'selected', tick === currentPrice && 'current']
    .filter(Boolean).join(' ');
  return <><tr class={rowClass}>
    <td>
      <strong class="market-ladder-price mono">{tick.toLocaleString()}</strong>
      <small>
        sats/ZSAT
        {tick === currentPrice && <b class="market-current-tag">{t('market.ladder.current')}</b>}
        {tick < currentPrice && hasLots && <b class="market-current-tag">{t('market.ladder.belowCurrent')}</b>}
        {burnBps > 0 && <em>{t('market.ladder.burn').replace('{percent}', formatBurnPercent(burnBps))}</em>}
      </small>
    </td>
    <td class="market-ladder-amount mono" data-depth={props.depthStep}>
      {availableZsat}{' '}<small>ZSAT</small>
      {tradingZsat && <small class="market-ladder-trading">
        {t('market.tradingAmount', { amount: tradingZsat })}
      </small>}
    </td>
    <td class="market-ladder-actions">
      <button type="button" onClick={() => props.onSelectList(tick)}>
        {t('market.ladder.list')}
      </button>
      <button
        type="button"
        disabled={!hasLots || !marketOpen}
        onClick={() => props.onSelectBuy(tick)}
      >
        {t('market.ladder.buy')}
      </button>
    </td>
  </tr>
  {!hasLots && tradingZsat && <tr class="market-ladder-trading-note">
    <td colSpan={3}>{t('market.tradingExplanation')}</td>
  </tr>}</>;
}
