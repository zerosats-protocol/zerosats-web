import { useEffect, useState } from 'preact/hooks';
import type { ApiNetworkStatus, ZsatApi } from '../api';
import { formatAtomicZsat } from '../market/format-atomic-zsat';
import type { Locale } from '../i18n';
import type { Translator } from './page-types';

// What a first-time visitor sees under the hero once the market is open: the live state of the network in four
// figures, how to get ZSAT now that minting is over, and what the protocol guarantees.
type HomeMarketIntroProps = {
  api: ZsatApi;
  dataVersion: number;
  locale: Locale;
  t: Translator;
  stakedNodeCount: number;
  onNavigate: (page: string) => void;
};

type Figure = { label: string; value: string | null; unit?: string; accent?: boolean };

// The four figures, in display order. A value the node did not report stays null and is shown as a dash.
export function homeMarketFigures(
  status: ApiNetworkStatus | null,
  stakedNodeCount: number,
  locale: string,
  t: Translator,
): Figure[] {
  const wholeZsat = (valueAtomic: bigint | null | undefined) => (valueAtomic === null || valueAtomic === undefined
    ? null : formatAtomicZsat(valueAtomic.toString(), 0, locale));
  const price = status?.marketPriceSatsPerZsat ?? null;
  return [
    { label: t('home.figurePrice'), value: price === null ? null : price.toLocaleString(locale),
      unit: 'sats/ZSAT', accent: true },
    { label: t('home.figureIssued'), value: wholeZsat(status?.issuedAtomic), unit: 'ZSAT' },
    { label: t('home.figureBurned'), value: wholeZsat(status?.cumulativeBurnAtomic), unit: 'ZSAT' },
    { label: t('home.figureNodes'), value: stakedNodeCount.toLocaleString(locale) },
  ];
}

export function HomeMarketIntro(props: HomeMarketIntroProps) {
  const { api, dataVersion, locale, t, onNavigate } = props;
  const [status, setStatus] = useState<ApiNetworkStatus | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api.getNetworkStatus().then((networkStatus) => {
      if (active) setStatus(networkStatus);
    }).catch((error: unknown) => {
      // The figures are optional on this page: without the node they show dashes; the cause goes to the console.
      console.warn('Home figures unavailable.', error);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [api, dataVersion]);

  const figures = homeMarketFigures(status, props.stakedNodeCount, locale, t);
  const steps = [
    { title: t('home.step1Title'), body: t('home.step1Body') },
    { title: t('home.step2Title'), body: t('home.step2Body'), page: 'market', action: t('home.step2Action') },
    { title: t('home.step3Title'), body: t('home.step3Body'), page: 'transfer', action: t('home.step3Action') },
  ];
  const principles = [
    { label: t('home.privacyLabel'), title: t('home.principles'), body: t('home.principlesBody') },
    { label: t('home.proofLabel'), title: t('home.verify'), body: t('home.verifyBody') },
    { label: t('home.nodesLabel'), title: t('home.nodesTitle'), body: t('home.nodesBody') },
  ];

  return <>
    <dl class="home-figures" aria-label={t('home.figuresLabel')}>
      {figures.map((figure) => <div class="home-figure" key={figure.label}>
        <dt>{figure.label}</dt>
        <dd class={figure.accent ? 'mono home-figure-accent' : 'mono'}>
          {loading && figure.value === null
            ? <span class="skeleton home-figure-skeleton" aria-hidden="true" />
            : figure.value ?? '—'}
          {figure.value !== null && figure.unit && <small>{figure.unit}</small>}
        </dd>
      </div>)}
    </dl>

    <section class="home-start" aria-labelledby="home-start-title">
      <div class="home-section-heading">
        <span class="eyebrow-muted">{t('home.startEyebrow')}</span>
        <h2 id="home-start-title">{t('home.startTitle')}</h2>
      </div>
      <ol class="home-steps">
        {steps.map((step, index) => <li class="home-step" key={step.title}>
          <span class="home-step-number mono" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
          <h3>{step.title}</h3>
          <p>{step.body}</p>
          {step.page && <button type="button" class="text-link home-step-action"
            onClick={() => onNavigate(step.page)}>{step.action} →</button>}
        </li>)}
      </ol>
    </section>

    <section class="home-principles" aria-label={t('home.principlesLabel')}>
      {principles.map((principle) => <article class="home-principle" key={principle.label}>
        <span class="eyebrow-muted">{principle.label}</span>
        <h3>{principle.title}</h3>
        <p>{principle.body}</p>
      </article>)}
    </section>
  </>;
}
