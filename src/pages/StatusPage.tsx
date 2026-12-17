import { useEffect, useState } from 'preact/hooks';
import type { ApiNetworkStatus, ZsatApi } from '../api';
import type { ApiUpgradeStatus } from '../api/types';
import type { NodeDirectory } from '../api/node-directory';
import { PageFrame } from '../components/PageFrame';
import { NodeApiError } from '../api/node-client';
import { nodeStatusMessageKey } from '../api/node-status-message';
import type { Locale } from '../i18n';
import type { Translator } from './page-types';
import { isNodeDataSource } from '../api/node-data-source';
import { startStatusPolling } from './status-poll';
import { StatusOverview } from './StatusOverview';
import { StatusNodesSection } from './StatusNodesSection';
import { StatusUpgradeSection } from './StatusUpgradeSection';
import {
  MarketSection,
  MintSection,
  NetworkSection,
  SupplySection,
} from './StatusSections';

const NODE_LIST_REFRESH_MS = 60_000;

type StatusPageProps = {
  api: ZsatApi;
  locale: Locale;
  t: Translator;
};

export function StatusPage({ api, locale, t }: StatusPageProps) {
  const [status, setStatus] = useState<ApiNetworkStatus | null>(null);
  const [offline, setOffline] = useState(false);
  const [errorMessageKey, setErrorMessageKey] = useState<string | null>('statusPage.nodeOffline');
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);
  const [nodeDirectory, setNodeDirectory] = useState<NodeDirectory | null>(null);
  const [nodeCheckFailed, setNodeCheckFailed] = useState(false);
  const [upgradeStatus, setUpgradeStatus] = useState<ApiUpgradeStatus | null | undefined>(undefined);

  useEffect(() => startStatusPolling(
    () => api.getNetworkStatus(),
    (networkStatus) => {
      setStatus(networkStatus);
      setLastCheckedAt(new Date());
      setOffline(false);
    },
    (error) => {
      setErrorMessageKey(error instanceof NodeApiError
        ? nodeStatusMessageKey(error.code)
        : 'statusPage.nodeOffline');
      setOffline(true);
    },
  ), [api]);

  // The upgrade section waits for the full check (every node), so it loads apart from the rest of the page.
  useEffect(() => startStatusPolling(() => api.getUpgradeStatus(), setUpgradeStatus, () => setUpgradeStatus(null)),
    [api]);

  // The node list asks up to MAX_PROBED_NODES nodes directly, so it refreshes on its own, slower schedule.
  useEffect(() => startStatusPolling(
    () => api.getNodeDirectory(),
    (directory) => {
      setNodeDirectory(directory);
      setNodeCheckFailed(false);
    },
    () => setNodeCheckFailed(true),
    NODE_LIST_REFRESH_MS,
  ), [api]);

  return <PageFrame
    locale={locale}
    eyebrow={t('statusPage.eyebrow')}
    title={t('statusPage.title')}
    subtitle={t(isNodeDataSource ? 'statusPage.subtitleLive' : 'statusPage.subtitle')}
    t={t}
    className="network-status-page"
  >
    {!isNodeDataSource && <p class="demo-note">{t('common.exampleData')}</p>}
    {status && <div class="status-freshness" role="status">
      <span class={offline ? 'stale' : 'current'} aria-hidden="true" />
      <span>{offline ? t('statusPage.stale') : t('statusPage.refreshing')}</span>
      {lastCheckedAt && <time dateTime={lastCheckedAt.toISOString()}>
        {t('statusPage.updatedAt', { time: lastCheckedAt.toLocaleTimeString(locale) })}
      </time>}
    </div>}
    {offline && errorMessageKey !== null && <p class="status-data-error" role="alert">{t(errorMessageKey)}</p>}
    {!status && !offline && <p class="status-loading" role="status">{t('statusPage.loading')}</p>}
    {status && <>
      <StatusOverview status={status} locale={locale} t={t} />
      <div class="status-details-grid">
        <NetworkSection status={status} locale={locale} t={t} />
        <MintSection status={status} locale={locale} t={t} />
        <MarketSection status={status} locale={locale} t={t} />
        <SupplySection status={status} locale={locale} t={t} />
      </div>
      <StatusNodesSection status={status} directory={nodeDirectory} failed={nodeCheckFailed} locale={locale} t={t} />
      <StatusUpgradeSection upgrade={upgradeStatus} directory={nodeDirectory} locale={locale} t={t} />
    </>}
  </PageFrame>;
}
