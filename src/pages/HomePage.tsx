import { lazy, Suspense } from 'preact/compat';
import type { PageProps } from './page-types';
import { isNodeDataSource } from '../api/node-data-source';
import type { ZsatApi } from '../api/types';
import { mintEnded } from '../mint/mint-start';
import { HomePendingClaim } from '../components/HomePendingClaim';
import { isPhaseTwoOpen } from '../node/launch-phase';
import { ACTIVE_NETWORK } from '../node/network';
import { routeHref } from '../routing';
import type { Locale } from '../i18n';
import type { Translator } from './page-types';
import { HomeHero } from './home/HomeHero';

// Everything under the first screen is a separate file with its own style sheet, fetched after the first screen.
const HomeSections = lazy(() => import('./home/HomeSections').then((module) => ({ default: module.HomeSections })));

export function homeMarketWaitBlocks(blocksUntilOpen: number | null | undefined): number | null {
  return blocksUntilOpen !== null && blocksUntilOpen !== undefined && blocksUntilOpen > 0
    ? blocksUntilOpen : null;
}

export function HomeActions(props: {
  mintClosed: boolean;
  stage: PageProps['stage'];
  marketWaitBlocks: number | null;
  phaseTwoOpen?: boolean;
  locale: Locale;
  t: Translator;
  onNavigate: (page: string) => void;
}) {
  const { mintClosed, stage, marketWaitBlocks, phaseTwoOpen = true, locale, t, onNavigate } = props;
  return <div class="hero-actions">
    {!mintClosed && <button class="button button-primary" onClick={() => onNavigate('mint')}>
      {t('home.ctaMint')}<span aria-hidden="true">↗</span>
    </button>}
    {/* Once the market is open, buying is the one thing a newcomer can do: it is the primary action. */}
    <button class={stage === 'market' ? 'button button-primary' : 'button button-quiet'}
      disabled={stage !== 'market'} onClick={() => onNavigate('market')}>
      {stage !== 'market' && marketWaitBlocks !== null && phaseTwoOpen
        ? t('home.marketOpensIn', { blocks: marketWaitBlocks.toLocaleString(locale) })
        : stage === 'market' ? t('home.ctaBuy') : t('home.ctaTrade')}
      {stage === 'market' && <span aria-hidden="true">↗</span>}
    </button>
    <button class="button button-quiet" disabled={!phaseTwoOpen} onClick={() => onNavigate('transfer')}>
      {t('home.ctaTransfer')}</button>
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
  const phaseTwoOpen = isPhaseTwoOpen(ACTIVE_NETWORK, snapshot.launchPhase);
  const marketOpen = stage === 'market' && !waiting;
  // The market phase keeps the statement of what ZSAT is: most visitors now did not take part in the mint.
  const premarket = stage === 'premarket' && phaseTwoOpen;
  const title = premarket ? t('home.premarketTitle') : t('home.mintTitle');
  // One plain sentence under the title says what ZSAT is, or what the current phase means.
  const body = premarket ? t('home.premarketBody') : t('home.mintBody');
  const copy = <>
    <p class="hero-body">{body}</p>
    {marketOpen && <p class="hero-body home-market-lead">{t('home.marketLead')}</p>}
    {!phaseTwoOpen && <p class="hero-body hero-phase">{t('launchPhase.body')}</p>}
    {waiting && <p class="hero-waiting" role="status">{waiting.line}</p>}
    {waiting && <p class="hero-schedule">{waiting.schedule}</p>}
  </>;
  const actions = <>
    {isNodeDataSource && !waiting && <HomePendingClaim api={api} dataVersion={dataVersion} locale={locale} t={t}
      onClaim={phaseTwoOpen ? () => onNavigate('claim') : undefined} />}
    <HomeActions mintClosed={mintClosed} stage={stage} marketWaitBlocks={marketWaitBlocks}
      phaseTwoOpen={phaseTwoOpen} locale={locale} t={t} onNavigate={onNavigate} />
  </>;
  return <div class="home-page">
    <HomeHero api={api} dataVersion={dataVersion} locale={locale} t={t} snapshot={snapshot} title={title}
      splitTitle={!premarket} marketOpen={marketOpen} copy={copy} actions={actions} waiting={Boolean(waiting)} />
    {/* Until the sections arrive, a screen's height is kept for them: on a very tall window the links below would
        otherwise show first and then be pushed down (hint 8). */}
    <Suspense fallback={<div class="home-sections-pending" aria-hidden="true" />}>
      <HomeSections api={api} dataVersion={dataVersion} locale={locale} t={t} snapshot={snapshot}
        marketOpen={marketOpen} onNavigate={onNavigate} />
    </Suspense>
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
      {phaseTwoOpen && <>{' / '}<a class="text-link" href={routeHref(`/${locale}/claim`)} onClick={(event) => {
        event.preventDefault();
        onNavigate('claim');
      }}>{t('home.claim')}</a></>}
    </p>}
  </div>;
}
