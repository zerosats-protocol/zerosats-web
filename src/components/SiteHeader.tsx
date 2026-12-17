import type { Locale } from '../i18n';
import { locales } from '../i18n';
import { isPhaseTwoOpen, type LaunchPhaseView } from '../node/launch-phase';
import { ACTIVE_NETWORK } from '../node/network';
import { MainNavigation } from './SiteNavigation';
import type { Translator } from '../pages/page-types';
import { routeHref } from '../routing';
import { LogoMark } from './LogoMark';
import { RehearsalNotice } from './RehearsalNotice';
import { WalletAccountControl } from './WalletAccountControl';
import { WalletConnectionHint } from './WalletConnectionHint';
import { BackupPromptDialog } from './BackupPromptDialog';
import type { ZsatApi } from '../api/types';
import type { TransactionSummary } from '../api/types';

interface SiteHeaderProps {
  locale: Locale;
  pageName: string;
  height: number | null;
  t: Translator;
  onNavigate: (page: string) => void;
  onChangeLocale: (locale: Locale) => void;
  api: ZsatApi;
  dataVersion: number;
  mintClosed?: boolean;
  pathname: string;
  legacyWalletOpenCount: number;
  onTransaction: (summary: TransactionSummary, onConfirmed?: () => void) => void;
  feeRateSatPerVb?: number | null;
  launchPhase?: LaunchPhaseView | null;
}

export function SiteHeader(props: SiteHeaderProps) {
  const { locale, pageName, height, t, onNavigate, onChangeLocale, api, dataVersion } = props;
  return <>
  <RehearsalNotice t={t} />
  <header class="site-header">
    <a
      class="brand"
      href={routeHref(`/${locale}`)}
      onClick={(event) => {
        event.preventDefault();
        onNavigate('home');
      }}
      aria-label={t('brand.name')}
    >
      <span class="brand-word">ZER<span class="brand-o">
        <LogoMark className="logo-small" size={19} />
      </span>SATS</span>
    </a>
    <MainNavigation pageName={pageName} locale={locale} t={t} onNavigate={onNavigate}
      mintClosed={props.mintClosed} />
    <div class="header-tools">
      <WalletAccountControl api={api} dataVersion={dataVersion} locale={locale} t={t}
        onNavigate={onNavigate} pathname={props.pathname}
        legacyWalletOpenCount={props.legacyWalletOpenCount} onTransaction={props.onTransaction}
        feeRateSatPerVb={props.feeRateSatPerVb}
        phaseTwoOpen={isPhaseTwoOpen(ACTIVE_NETWORK, props.launchPhase)} />
      {height !== null && <span
        class="header-height"
        aria-label={t('common.bitcoinBlockHeight')}
        title={t('common.bitcoinBlockHeight')}
      >#{height.toLocaleString(locale)}</span>}
      <label class="locale-switch" aria-label={t('settings.language')}>
        <span>◎</span>
        <select value={locale} onChange={(event) => onChangeLocale(
          (event.currentTarget as HTMLSelectElement).value as Locale,
        )}>
          {locales.map((code) => <option key={code} value={code}>{t(`languages.${code}`)}</option>)}
        </select>
      </label>
      <a
        class="settings-link"
        href={routeHref(`/${locale}/settings`)}
        onClick={(event) => {
          event.preventDefault();
          onNavigate('settings');
        }}
        aria-label={t('common.openSettings')}
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none">
          <path
            d="M10 2v3m0 10v3M2 10h3m10 0h3M4.3 4.3l2.1 2.1m7.2 7.2 2.1 2.1m0-11.4-2.1 2.1m-7.2 7.2-2.1 2.1"
            stroke="currentColor"
            stroke-width="1.2"
          />
          <circle cx="10" cy="9.7" r="2.2" stroke="currentColor" stroke-width="1.2"/>
        </svg>
      </a>
    </div>
  </header>
  <WalletConnectionHint t={t} />
  <BackupPromptDialog t={t} />
  </>;
}
