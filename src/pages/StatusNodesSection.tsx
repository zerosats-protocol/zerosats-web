import type { ApiNetworkStatus } from '../api';
import type { NodeDirectory, NodeDirectoryRow } from '../api/node-directory';
import { MAX_PROBED_NODES } from '../api/node-directory';
import type { Locale } from '../i18n';
import type { Translator } from './page-types';

type StatusNodesSectionProps = {
  status: ApiNetworkStatus;
  // Null until the first node check finishes.
  directory: NodeDirectory | null;
  failed: boolean;
  locale: Locale;
  t: Translator;
};

// Staked nodes: the chain's count of valid stakes (validNodeCount), which also counts stakes without a public API
// address; the list below only has the stakes that published one. The opening threshold reads as what the market
// needs, never as a second count of nodes (board item h9: "2 / 1 staked node" read as one node staked).
export function getStakedNodeSummary(
  status: ApiNetworkStatus,
  directory: NodeDirectory | null,
  locale: Locale,
  t: Translator,
): string | null {
  const stakedNodeCount = status.stakedNodeCount ?? directory?.stakedNodeCount ?? null;
  if (stakedNodeCount === null) return null;
  const threshold = status.openingNodeThreshold;
  const summary = threshold === null
    ? stakedNodeCount.toLocaleString(locale)
    : t('statusPage.nodesWithThreshold', { count: stakedNodeCount.toLocaleString(locale),
      threshold: threshold.toLocaleString(locale) });
  if (directory === null || !directory.stakedListAvailable || directory.stakedNodeCount === stakedNodeCount) {
    return summary;
  }
  return `${summary} · ${t('statusPage.nodeList.withApiAddress', {
    count: directory.stakedNodeCount.toLocaleString(locale),
  })}`;
}

export function getNodeRowCells(row: NodeDirectoryRow, locale: Locale, t: Translator) {
  return {
    role: t(`statusPage.nodeList.role.${row.role}`),
    stakeId: row.stakeId === null ? null : `${row.stakeId.slice(0, 8)}…${row.stakeId.slice(-8)}`,
    height: row.height === null ? '—' : `#${row.height.toLocaleString(locale)}`,
    // Nothing is known about a node this site does not connect to, its state root included.
    stateRoot: row.reachability === 'not_connected' ? '—' : t(`statusPage.nodeList.root.${row.rootAgreement}`),
    lastDigest: row.lastDigestHeight === null ? '—' : `#${row.lastDigestHeight.toLocaleString(locale)}`,
    runningVersion: row.runningVersion === null ? '—' : `v${row.runningVersion}`,
    reachability: t(`statusPage.nodeList.reachability.${row.reachability}`),
  };
}

function NodeRow({ row, locale, t }: { row: NodeDirectoryRow; locale: Locale; t: Translator }) {
  const cells = getNodeRowCells(row, locale, t);
  return <tr class={`node-list-row node-${row.reachability} root-${row.rootAgreement}`}>
    <td class="node-list-node"><div>
      <span class={`node-role node-role-${row.role}`}>{cells.role}</span>
      <code class="node-api-url">{row.apiUrl}</code>
      {cells.stakeId !== null && <code class="node-stake-id" title={row.stakeId ?? undefined}>{cells.stakeId}</code>}
    </div></td>
    {/* One child per cell: on narrow screens the label is a grid column next to it. */}
    <td data-label={t('statusPage.nodeList.height')}><span>{cells.height}</span></td>
    <td data-label={t('statusPage.nodeList.stateRoot')} class="node-root"><span>{cells.stateRoot}</span></td>
    <td data-label={t('statusPage.nodeList.lastDigest')}><span>{cells.lastDigest}</span></td>
    <td data-label={t('statusPage.nodeList.runningVersion')}><span>{cells.runningVersion}</span></td>
    <td data-label={t('statusPage.nodeList.availability')}>
      <span><span class="node-dot" aria-hidden="true" />{cells.reachability}</span>
    </td>
  </tr>;
}

export function StatusNodesSection({ status, directory, failed, locale, t }: StatusNodesSectionProps) {
  const stakedSummary = getStakedNodeSummary(status, directory, locale, t);
  const uncheckedCount = directory?.rows.filter((row) => row.reachability === 'unchecked').length ?? 0;
  const notConnectedCount = directory?.rows.filter((row) => row.reachability === 'not_connected').length ?? 0;
  const outdatedCount = directory?.rows.filter((row) => row.reachability === 'outdated'
    || row.reachability === 'not_current').length ?? 0;
  return <section class="status-section node-list-section">
    <h2>{t('statusPage.nodeList.title')}</h2>
    <div class="status-rows">
      {stakedSummary !== null && <div class="status-row">
        <span>{t('statusPage.nodes')}</span><strong>{stakedSummary}</strong>
      </div>}
      {directory !== null && <div class="status-row">
        <span>{t('statusPage.nodeList.knownObservers')}</span>
        <strong>{directory.observerNodeCount.toLocaleString(locale)}</strong>
      </div>}
    </div>
    {failed && <p class="status-data-error" role="alert">{t('statusPage.nodeList.checkFailed')}</p>}
    {directory !== null && !directory.stakedListAvailable && <p class="status-data-error" role="alert">
      {t('statusPage.nodeList.stakedListUnavailable')}
    </p>}
    {directory === null && !failed && <p class="status-loading" role="status">{t('statusPage.nodeList.loading')}</p>}
    {directory !== null && directory.rows.length === 0 && <p class="demo-note">{t('statusPage.nodeList.empty')}</p>}
    {directory !== null && directory.rows.length > 0 && <div class="node-list-scroll">
      <table class="node-list">
        <thead><tr>
          <th scope="col">{t('statusPage.nodeList.node')}</th>
          <th scope="col">{t('statusPage.nodeList.height')}</th>
          <th scope="col">{t('statusPage.nodeList.stateRoot')}</th>
          <th scope="col">{t('statusPage.nodeList.lastDigest')}</th>
          <th scope="col">{t('statusPage.nodeList.runningVersion')}</th>
          <th scope="col">{t('statusPage.nodeList.availability')}</th>
        </tr></thead>
        <tbody>
          {directory.rows.map((row) => <NodeRow key={`${row.role}-${row.stakeId ?? row.apiUrl}`}
            row={row} locale={locale} t={t} />)}
        </tbody>
      </table>
    </div>}
    {directory !== null && directory.comparedAtHeight !== null && <p class="node-list-note">
      {t('statusPage.nodeList.comparedAt', { height: directory.comparedAtHeight.toLocaleString(locale) })}
    </p>}
    {uncheckedCount > 0 && <p class="node-list-note">
      {t('statusPage.nodeList.uncheckedNote', { count: MAX_PROBED_NODES })}
    </p>}
    {notConnectedCount > 0 && <p class="node-list-note">{t('statusPage.nodeList.notConnectedNote')}</p>}
    {outdatedCount > 0 && <p class="node-list-note">{t('statusPage.nodeList.outdatedNote')}</p>}
    <p class="node-list-note">{t('statusPage.nodeList.observerNote')}</p>
  </section>;
}
