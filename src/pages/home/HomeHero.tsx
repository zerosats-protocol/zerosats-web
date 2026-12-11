import type { ComponentChildren } from 'preact';
import { useMemo, useRef } from 'preact/hooks';
import type { ZsatApi } from '../../api/types';
import { LogoMark } from '../../components/LogoMark';
import { TestnetNotice } from '../../components/TestnetNotice';
import type { Locale } from '../../i18n';
import type { NodeSnapshot } from '../../node/snapshot-types';
import type { Translator } from '../page-types';
import { HERO_TITLE_UPPER_CASE, splitHeroTitle, type HeroTitleLine } from './hero-title';
import { scrambleNoisePool, useHeroScramble } from './hero-scramble';
import { homeReadoutItems, useHomeNetworkStatus, useNodeAgreement, type HomeReadoutItem } from './home-readout';
import { useHeroRing } from './use-hero-ring';

export interface HomeHeroProps {
  api: ZsatApi;
  dataVersion: number;
  locale: Locale;
  t: Translator;
  snapshot: NodeSnapshot;
  title: string;
  // The statement title (home.mintTitle) is drawn in the large split layout; the premarket title is a plain sentence.
  splitTitle: boolean;
  marketOpen: boolean;
  // Lines under the title: the body, the market lead, and while the nodes wait, the waiting line and the schedule.
  copy: ComponentChildren;
  // The pending claim and the home actions.
  actions: ComponentChildren;
  waiting: boolean;
}

function HomeReadout({ items, label }: { items: HomeReadoutItem[]; label: string }) {
  if (items.length === 0) return null;
  return <ul class="home-readout" aria-label={label}>
    {items.map((item) => <li key={item.id} class={`home-readout-item${item.tone ? ` is-${item.tone}` : ''}`}>
      {item.label} <b>{item.value}</b>{item.unit && ` ${item.unit}`}
    </li>)}
  </ul>;
}

// The title for the eye: its lines and parts, each with a noise layer the reveal draws over it (hero-scramble.ts).
// Screen readers get the sentence from the visually hidden copy beside it instead.
function HeroTitleLines({ lines }: { lines: HeroTitleLine[] }) {
  return <span class="home-hero-lines" aria-hidden="true">
    {lines.map((line, lineIndex) => <span class="home-hero-line" key={lineIndex}>
      {line.map((part, partIndex) => <span class={`home-hero-part is-${part.tone}`} key={partIndex}>
        <span class="home-hero-final">{part.text}</span>
        <span class="home-hero-noise" data-hero-noise="" />
      </span>)}
    </span>)}
  </span>;
}

function useReadout(props: HomeHeroProps): HomeReadoutItem[] {
  const { snapshot, locale, t } = props;
  const mockAgreement = snapshot.node.networkNodes > 0
    ? { checked: snapshot.node.matchingNodes, total: snapshot.node.networkNodes } : null;
  const agreement = useNodeAgreement(props.dataVersion, mockAgreement);
  const { status } = useHomeNetworkStatus(props.api, props.dataVersion, props.marketOpen);
  return homeReadoutItems({
    height: snapshot.height,
    agreement: props.waiting ? null : agreement,
    waitingNodeCount: props.waiting ? snapshot.observerNodeCount : null,
    stakedNodeCount: props.waiting || props.marketOpen ? null : snapshot.stakedNodeCount,
    priceSatsPerZsat: props.marketOpen ? status?.marketPriceSatsPerZsat ?? null : null,
    upgrade: snapshot.upgrade,
    locale,
    t,
  });
}

export function HomeHero(props: HomeHeroProps) {
  const { locale, t, title } = props;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const hostRef = useRef<HTMLElement>(null);
  const backRef = useRef<HTMLCanvasElement>(null);
  const frontRef = useRef<HTMLCanvasElement>(null);
  const grainRef = useRef<HTMLCanvasElement>(null);
  useHeroRing({ host: hostRef, back: backRef, front: frontRef, grain: grainRef, title: titleRef },
    props.snapshot.height);
  const lines = useMemo((): HeroTitleLine[] => props.splitTitle
    ? splitHeroTitle(title, locale) : [[{ text: title, tone: 'solid' }]], [title, locale, props.splitTitle]);
  // A cut that did not fit leaves one line: that title is laid out (and revealed) as a plain one (L3).
  const split = lines.length > 1;
  const parts = lines.flatMap((line) => line.map((part) => part.text));
  useHeroScramble(titleRef, split ? parts : [], scrambleNoisePool(t('home.mintBody')));
  const readout = useReadout(props);
  const titleClass = [
    'home-hero-title',
    split ? 'is-split' : 'is-plain',
    split && lines.length === 3 ? 'is-three-lines' : '',
    split && HERO_TITLE_UPPER_CASE.includes(locale) ? 'is-upper' : '',
  ].filter(Boolean).join(' ');

  // The ring's own area (hero-ring.ts reads its box): on a phone a band above the text, which the text never covers
  // (12-11); on a wide screen the whole first screen, the ring right of the title.
  return <section class="home-hero" data-hero-host="" ref={hostRef}>
    <div class="home-hero-stage" data-hero-stage="" aria-hidden="true">
      <LogoMark className="home-hero-fallback" />
    </div>
    <canvas class="home-hero-canvas is-back" aria-hidden="true" ref={backRef} />
    <canvas class="home-hero-canvas is-front" aria-hidden="true" ref={frontRef} />
    <canvas class="home-hero-canvas is-grain" aria-hidden="true" ref={grainRef} />
    <div class="home-hero-main">
      <TestnetNotice locale={locale} t={t} />
      <div class="home-hero-top">
        {props.marketOpen && <p class="home-hero-eyebrow">
          <span class="home-hero-eyebrow-dot" aria-hidden="true" />{t('home.marketEyebrow')}
        </p>}
        <HomeReadout items={readout} label={t('home.readoutLabel')} />
      </div>
      <h1 class={titleClass} ref={titleRef}>
        <span class="visually-hidden">{title}</span>
        <HeroTitleLines lines={lines} />
      </h1>
      <div class="home-hero-foot">
        <div class="home-hero-copy">{props.copy}</div>
        <div class="home-hero-actions">{props.actions}</div>
      </div>
    </div>
  </section>;
}
