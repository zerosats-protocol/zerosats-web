import { useEffect, useRef } from 'preact/hooks';
import type { ZsatApi } from '../../api/types';
import { LogoMark } from '../../components/LogoMark';
import type { NodeSnapshot } from '../../node/snapshot-types';
import { routeHref } from '../../routing';
import type { Translator } from '../page-types';
import { HomeDecrypt } from './HomeDecrypt';
import { HomeFigures } from './HomeFigures';
import { KeepTail } from './KeepTail';
import { useNodeAgreement } from './home-readout';
import '../../styles/home-sections.css';

// Everything under the home page's first screen. Loaded after the first screen (HomePage imports it lazily), with
// its own style sheet. The band, the decrypt illustration, the principles and the open-source end show in every
// stage; the figures and the first steps only once the market is open.
export interface HomeSectionsProps {
  api: ZsatApi;
  dataVersion: number;
  locale: string;
  t: Translator;
  snapshot: NodeSnapshot;
  marketOpen: boolean;
  onNavigate: (page: string) => void;
}

// The public source of the validator and this site.
const SOURCE_URL = 'https://github.com/zerosats-protocol';
const NODE_GUIDE_URL = 'https://github.com/zerosats-protocol/zerosats-validator/blob/main/docs/OBSERVER-NODE.md';
// Copies of the word list in the band: enough to fill the widest screen while it slides by half its length.
const BAND_COPIES = 4;

// Six words, each only a word. Paused while off screen (Y6); hovering or focusing it pauses it too
// (home-sections.css).
function HomeBand({ t }: { t: Translator }) {
  const band = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!band.current) return;
    const element = band.current;
    const visibility = new IntersectionObserver(([entry]) => {
      element.classList.toggle('is-paused', !entry.isIntersecting);
    });
    visibility.observe(element);
    return () => visibility.disconnect();
  }, []);
  const words = [t('home.bandPrivate'), t('home.bandVerifiable'), t('home.bandOnBitcoin'), t('home.bandOpenSource'),
    t('home.bandNonCustodial'), t('home.bandZeroKnowledge')];
  return <div class="home-band" ref={band} role="marquee" tabIndex={0} aria-label={words.join(' · ')}>
    <div class="home-band-track" aria-hidden="true">
      {Array.from({ length: BAND_COPIES }, (_, copy) => words.map((word) => <span key={`${copy}-${word}`}>
        <span class="home-band-word">{word}</span><span class="home-band-mark">∅</span>
      </span>))}
    </div>
  </div>;
}

function HomePrinciples({ locale, t }: { locale: string; t: Translator }) {
  const rows = [
    { title: t('home.principles'), body: t('home.principlesBody') },
    { title: t('home.verify'), body: t('home.verifyBody') },
    { title: t('home.nodesTitle'), body: t('home.nodesBody') },
  ];
  return <section class="home-principles" aria-labelledby="home-principles-title">
    <h2 class="visually-hidden" id="home-principles-title">{t('home.principlesLabel')}</h2>
    {rows.map((row, index) => <article class="home-principle home-pad" key={row.title}>
      <span class="home-principle-index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
      <h3><KeepTail text={row.title} locale={locale} /></h3>
      <p>{row.body}</p>
    </article>)}
  </section>;
}

function pageLink(locale: string, page: string, onNavigate: (page: string) => void) {
  return {
    href: routeHref(`/${locale}/${page}`),
    onClick: (event: MouseEvent) => {
      event.preventDefault();
      onNavigate(page);
    },
  };
}

function HomeSteps({ locale, t, onNavigate }: Pick<HomeSectionsProps, 'locale' | 't' | 'onNavigate'>) {
  const steps = [
    { title: t('home.step1Title'), body: t('home.step1Body') },
    { title: t('home.step2Title'), body: t('home.step2Body'), page: 'market', action: t('home.step2Action') },
    { title: t('home.step3Title'), body: t('home.step3Body'), page: 'transfer', action: t('home.step3Action') },
  ];
  return <section class="home-start home-pad" aria-labelledby="home-start-title">
    <p class="home-tag">{t('home.startEyebrow')}</p>
    <h2 id="home-start-title"><KeepTail text={t('home.startTitle')} locale={locale} /></h2>
    <ol class="home-steps">
      {steps.map((step, index) => <li class="home-step" key={step.title}>
        <span class="home-step-number">{t('home.stepNumber', { n: String(index + 1).padStart(2, '0') })}</span>
        <h3><KeepTail text={step.title} locale={locale} /></h3>
        <p>{step.body}</p>
        {step.page && <a class="home-step-action" {...pageLink(locale, step.page, onNavigate)}>
          {step.action} <span aria-hidden="true">↗</span>
        </a>}
      </li>)}
    </ol>
  </section>;
}

type EndLink = { id: string; label: string; primary?: boolean } & ({ page: string } | { url: string });

// The closing links are a list: one more outside link is one more entry.
function HomeSourceEnd({ locale, t, marketOpen, onNavigate }: Pick<HomeSectionsProps, 'locale' | 't' |
  'marketOpen' | 'onNavigate'>) {
  const links: EndLink[] = [
    ...(marketOpen ? [{ id: 'buy', label: t('home.ctaBuy'), page: 'market', primary: true }] : []),
    { id: 'node', label: t('common.runNode'), url: NODE_GUIDE_URL },
    { id: 'source', label: t('home.sourceView'), url: SOURCE_URL },
  ];
  // Chinese and Japanese sentences follow each other without a space.
  const gap = /^(zh|ja)/.test(locale) ? '' : ' ';
  const title = `${t('home.sourceTitle')}${gap}${t('home.sourceRunNode')}`;
  return <section class="home-source" aria-labelledby="home-source-title">
    <div class="home-source-top home-pad">
      <h2 id="home-source-title"><KeepTail text={title} locale={locale} /></h2>
      <div class="home-source-links">
        {links.map((link) => <a key={link.id} class={`button ${link.primary ? 'button-primary' : 'button-quiet'}`}
          {...('url' in link ? { href: link.url, target: '_blank', rel: 'noopener noreferrer' }
            : pageLink(locale, link.page, onNavigate))}>
          {link.label}<span aria-hidden="true">↗</span>
        </a>)}
      </div>
    </div>
    {/* The wordmark drawn with the header's own mark (Y3), so the page carries one version of the logo. */}
    <p class="home-wordmark" aria-hidden="true">ZER<LogoMark className="home-wordmark-mark" />SATS</p>
  </section>;
}

export function HomeSections(props: HomeSectionsProps) {
  const { api, dataVersion, locale, t, snapshot, marketOpen, onNavigate } = props;
  const mockAgreement = snapshot.node.networkNodes > 0
    ? { checked: snapshot.node.matchingNodes, total: snapshot.node.networkNodes } : null;
  const agreement = useNodeAgreement(dataVersion, mockAgreement);
  return <div class="home-sections">
    <HomeBand t={t} />
    <HomeDecrypt locale={locale} t={t} />
    <HomePrinciples locale={locale} t={t} />
    {marketOpen && <HomeFigures api={api} dataVersion={dataVersion} locale={locale} t={t} height={snapshot.height}
      stakedNodeCount={snapshot.stakedNodeCount} agreement={agreement} />}
    {marketOpen && <HomeSteps locale={locale} t={t} onNavigate={onNavigate} />}
    <HomeSourceEnd locale={locale} t={t} marketOpen={marketOpen} onNavigate={onNavigate} />
  </div>;
}
