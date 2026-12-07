import type { NetworkStage } from '../node/snapshot-types';
import type { Locale } from '../i18n';
import type { Translator } from '../pages/page-types';
import { routeHref } from '../routing';

const mainItems = ['mint', 'market', 'transfer'] as const;
const mobileItems = ['mint', 'market', 'transfer'] as const;

type NavigationLinkProps = {
  item: (typeof mainItems)[number];
  pageName: string;
  locale: Locale;
  label: string;
  onNavigate: (page: string) => void;
};

export function MainNavigation({
  pageName,
  locale,
  t,
  onNavigate,
  mintClosed = false,
}: {
  pageName: string;
  locale: Locale;
  t: Translator;
  onNavigate: (page: string) => void;
  mintClosed?: boolean;
}) {
  return (
    <nav class="desktop-nav" aria-label={t('nav.mainNavigation')}>
      {mainItems.filter((item) => !mintClosed || item !== 'mint').map((item) => (
        <NavigationLink
          key={item}
          item={item}
          pageName={pageName}
          locale={locale}
          label={t(`nav.${item}`)}
          onNavigate={onNavigate}
        />
      ))}
    </nav>
  );
}

export function MobileNavigation({
  pageName,
  locale,
  t,
  onNavigate,
  mintClosed = false,
}: {
  pageName: string;
  locale: Locale;
  t: Translator;
  onNavigate: (page: string) => void;
  mintClosed?: boolean;
}) {
  return (
    <nav class="mobile-tabs" aria-label={t('nav.mobileNavigation')}>
      {mobileItems.filter((item) => !mintClosed || item !== 'mint').map((item) => (
        <MobileNavigationLink
          key={item}
          item={item}
          pageName={pageName}
          locale={locale}
          label={t(`mobile.${item}`)}
          onNavigate={onNavigate}
        />
      ))}
    </nav>
  );
}

export function DevControl({
  stage,
  t,
  onChangeStage,
}: {
  stage: NetworkStage;
  t: Translator;
  onChangeStage: (stage: NetworkStage) => void;
}) {
  return (
    <div class="dev-control" data-demo-stage-switch="true">
      <span>{t('common.stageControl')}</span>
      <select
        aria-label={t('common.stageControl')}
        value={stage}
        onChange={(event) => onChangeStage((event.currentTarget as HTMLSelectElement).value as NetworkStage)}
      >
        {(['mint', 'premarket', 'market'] as const).map((value) => (
          <option key={value} value={value}>
            {t(`common.${value}`)}
          </option>
        ))}
      </select>
      <span class="dev-only">DEMO</span>
    </div>
  );
}

function NavigationLink(props: NavigationLinkProps) {
  const { item, pageName, locale, label, onNavigate } = props;
  return (
    <a
      class={pageName === item ? 'active' : ''}
      href={routeHref(`/${locale}/${item}`)}
      onClick={(event) => {
        event.preventDefault();
        onNavigate(item);
      }}
    >
      {label}
    </a>
  );
}

type MobileNavigationLinkProps = NavigationLinkProps & {
  item: (typeof mobileItems)[number];
};

function MobileNavigationLink(props: MobileNavigationLinkProps) {
  const { item, pageName, locale, label, onNavigate } = props;
  const icons = {
    market: '⌁',
    mint: '⊕',
    transfer: '↗',
  };

  return (
    <a
      class={pageName === item ? 'active' : ''}
      href={routeHref(`/${locale}/${item}`)}
      onClick={(event) => {
        event.preventDefault();
        onNavigate(item);
      }}
    >
      <span class={`tab-icon icon-${item}`} aria-hidden="true">{icons[item]}</span>
      <span>{label}</span>
    </a>
  );
}
