import type { ApiNetworkStatus } from '../api';
import type { Locale } from '../i18n';
import type { Translator } from './page-types';

type StatusOverviewProps = {
  status: ApiNetworkStatus;
  locale: Locale;
  t: Translator;
};

export function StatusOverview({ status, locale, t }: StatusOverviewProps) {
  const root = `${status.statusRoot.slice(0, 12)}…${status.statusRoot.slice(-8)}`;
  return <section class="status-overview" aria-label={t('statusPage.overview')}>
    <div class="status-overview-card">
      <span>{t('statusPage.bitcoinHeight')}</span>
      <strong class="mono">#{status.bitcoinHeight.toLocaleString(locale)}</strong>
    </div>
    <div class="status-overview-card">
      <span>{t('statusPage.phase')}</span>
      <strong>{t(status.phaseTwoOpen || status.stage === 'mint' ? `stage.${status.stage}`
        : 'launchPhase.mintEnded')}</strong>
    </div>
    <div class="status-overview-card">
      <span>{t('statusPage.sharesSold')}</span>
      <strong class="mono">
        {status.mintedShares.toLocaleString(locale)} / {status.totalShares.toLocaleString(locale)}
      </strong>
    </div>
    <div class="status-overview-card">
      <span>{t('statusPage.rootShort')}</span>
      <strong class="mono">{root}</strong>
    </div>
  </section>;
}
