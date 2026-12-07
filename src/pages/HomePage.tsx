import type { PageProps } from './page-types';
import { NodeOrbit } from '../components/NodeOrbit';
import { isNodeDataSource } from '../api/node-data-source';
import type { ZsatApi } from '../api/types';
import { mintEnded } from '../mint/mint-start';
import { HomePendingClaim } from '../components/HomePendingClaim';
import { TestnetNotice } from '../components/TestnetNotice';
import { routeHref } from '../routing';
import type { Locale } from '../i18n';
import type { Translator } from './page-types';
import { HomeMarketIntro } from './HomeMarketIntro';

export function homeMarketWaitBlocks(blocksUntilOpen: number | null | undefined): number | null {
  return blocksUntilOpen !== null && blocksUntilOpen !== undefined && blocksUntilOpen > 0
    ? blocksUntilOpen : null;
}

export function HomeActions(props: {
  mintClosed: boolean;
  stage: PageProps['stage'];
  marketWaitBlocks: number | null;
  locale: Locale;
  t: Translator;
  onNavigate: (page: string) => void;
}) {
  const { mintClosed, stage, marketWaitBlocks, locale, t, onNavigate } = props;
  return <div class="hero-actions">
    {!mintClosed && <button class="button button-primary" onClick={() => onNavigate('mint')}>
      {t('home.ctaMint')}<span aria-hidden="true">↗</span>
    </button>}
    {/* Once the market is open, buying is the one thing a newcomer can do: it is the primary action. */}
    <button class={stage === 'market' ? 'button button-primary' : 'button button-quiet'}
      disabled={stage !== 'market'} onClick={() => onNavigate('market')}>
      {stage !== 'market' && marketWaitBlocks !== null
        ? t('home.marketOpensIn', { blocks: marketWaitBlocks.toLocaleString(locale) })
        : stage === 'market' ? t('home.ctaBuy') : t('home.ctaTrade')}
      {stage === 'market' && <span aria-hidden="true">↗</span>}
    </button>
    <button class="button button-quiet" onClick={() => onNavigate('transfer')}>{t('home.ctaTransfer')}</button>
  </div>;
}

// Shown while every node waits for the mint start: the line saying when it starts and the static mint facts.
export interface HomeWaiting {
  line: string;
  schedule: string;
}

export function HomePage({ api, dataVersion, locale, t, snapshot, stage, onNavigate, waiting }:
  PageProps & { api: ZsatApi; dataVersion: number; waiting?: HomeWaiting }) {
  const mintClosed = isNodeDataSource
    ? mintEnded(snapshot.height, snapshot.mintCloseHeight, snapshot.mintedShares, snapshot.totalShares)
    : stage !== 'mint';
  const marketWaitBlocks = homeMarketWaitBlocks(snapshot.marketBlocksUntilOpen);
  const marketOpen = stage === 'market' && !waiting;
  // The market phase keeps the statement of what ZSAT is: most visitors now did not take part in the mint.
  const title = stage === 'premarket' ? t('home.premarketTitle') : t('home.mintTitle');
  // One plain sentence under the title says what ZSAT is, or what the current phase means.
  const body = stage === 'premarket' ? t('home.premarketBody') : t('home.mintBody');
  return <>
    <div class="home-hero-stage">
      <section class="hero">
        <TestnetNotice locale={locale} t={t} />
        {marketOpen && <p class="eyebrow home-live">
          <span class="eyebrow-dot home-live-dot" aria-hidden="true" />{t('home.marketEyebrow')}
        </p>}
        <h1>{title}</h1>
        <p class="hero-body">{body}</p>
        {marketOpen && <p class="hero-body home-market-lead">{t('home.marketLead')}</p>}
        {waiting && <p class="hero-waiting" role="status">{waiting.line}</p>}
        {waiting && <p class="hero-schedule">{waiting.schedule}</p>}
        {isNodeDataSource && !waiting && <HomePendingClaim api={api} dataVersion={dataVersion} locale={locale} t={t}
          onClaim={() => onNavigate('claim')} />}
        <HomeActions mintClosed={mintClosed} stage={stage} marketWaitBlocks={marketWaitBlocks}
          locale={locale} t={t} onNavigate={onNavigate} />
      </section>
      <NodeOrbit
        height={snapshot.height}
        observerNodeCount={isNodeDataSource && !waiting ? null : snapshot.observerNodeCount}
        stakedNodeCount={waiting ? null : snapshot.stakedNodeCount}
        blockLabel={t('home.bitcoinBlockHeight')}
        blockWord={t('home.block')}
        observerLabel={waiting
          ? t(snapshot.observerNodeCount === 1 ? 'home.nodeOne' : 'home.nodes')
          : t(snapshot.observerNodeCount === 1 ? 'glossary.observerNode' : 'glossary.observerNodes')}
        stakedLabel={t(snapshot.stakedNodeCount === 1
          ? 'glossary.stakedNode' : 'glossary.stakedNodes')}
        locale={locale}
      />
    </div>
    {marketOpen && <HomeMarketIntro api={api} dataVersion={dataVersion} locale={locale} t={t}
      stakedNodeCount={snapshot.stakedNodeCount} onNavigate={onNavigate} />}
    <p class="home-tribute">
      <a class="text-link" href={routeHref(`/${locale}/tribute`)} onClick={(event) => {
        event.preventDefault();
        onNavigate('tribute');
      }}>{t('home.tribute')}</a>
    </p>
    {mintClosed && <p class="home-ended-mint">
      <a class="text-link" href={routeHref(`/${locale}/mint`)} onClick={(event) => {
        event.preventDefault();
        onNavigate('mint');
      }}>{t('home.mintEndedResults')}</a>
      {' / '}
      <a class="text-link" href={routeHref(`/${locale}/claim`)} onClick={(event) => {
        event.preventDefault();
        onNavigate('claim');
      }}>{t('home.claim')}</a>
    </p>}
  </>;
}
