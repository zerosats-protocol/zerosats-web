import type { ApiUpgradeStatus } from '../api/types';
import type { NodeDirectory } from '../api/node-directory';
import type { AgreedUpgradeProposal } from '../api/upgrade-proposal-agreement';
import { CopyTextButton } from '../components/CopyTextButton';
import type { Locale } from '../i18n';
import type { Translator } from './page-types';
import { ACTIVE_NETWORK } from '../node/network';
import {
  orderUpgradeProposals,
  shortHash,
  upgradeHelpParagraphs,
  upgradeProposalCells,
} from './status-upgrade-proposals';

type StatusUpgradeSectionProps = {
  // undefined until the first read; null when it failed.
  upgrade: ApiUpgradeStatus | null | undefined;
  directory: NodeDirectory | null;
  locale: Locale;
  t: Translator;
};

function ProposalCard({ proposal, cells, t }: {
  proposal: AgreedUpgradeProposal;
  cells: ReturnType<typeof upgradeProposalCells>;
  t: Translator;
}) {
  return <li class={`upgrade-proposal upgrade-proposal-${proposal.status.toLowerCase()}`}>
    <div class="upgrade-proposal-head">
      <h3>{cells.title}</h3>
      <span class="upgrade-proposal-status">{cells.status}</span>
    </div>
    <p class="upgrade-proposal-explanation">{cells.explanation}</p>
    <div class="status-rows">
      <div class="status-row">
        <span>{t('statusPage.upgrades.proposer')}</span>
        <strong>{cells.proposer === null ? '—' : <>
          <code title={cells.proposer.stakeId}>{shortHash(cells.proposer.stakeId)}</code>
          {cells.proposer.apiUrl !== null && <code class="node-api-url">{cells.proposer.apiUrl}</code>}
        </>}</strong>
      </div>
      <div class="status-row">
        <span>{t('statusPage.upgrades.window')}</span><strong>{cells.window}</strong>
      </div>
      {cells.votes !== null && <div class="status-row">
        <span>{t('statusPage.upgrades.support')}</span><strong>{cells.votes}</strong>
      </div>}
      <div class="status-row">
        <span>{t('statusPage.upgrades.activation')}</span><strong>{cells.activation}</strong>
      </div>
      <div class="status-row">
        <span>{t('statusPage.upgrades.ruleHash')}</span>
        <strong class="sensitive-identifier"><code title={proposal.ruleHash}>{cells.ruleHash}</code></strong>
        <CopyTextButton value={proposal.ruleHash} t={t} copyFailedKey="claimBench.copyFailed" />
      </div>
    </div>
    {cells.notImplemented !== null && <p class="node-list-note">{cells.notImplemented}</p>}
  </li>;
}

// Rule upgrade proposals: visible while they still signal, so that a proposal can be read and
// discussed during its window rather than discovered once it has locked in.
export function StatusUpgradeSection({ upgrade, directory, locale, t }: StatusUpgradeSectionProps) {
  if (upgrade === undefined) return null;
  const agreed = upgrade?.proposals ?? null;
  const unlisted = agreed?.proposalCount != null && agreed.listedCount !== null
    ? agreed.proposalCount - agreed.listedCount : 0;
  const { shown, notShownCount } = orderUpgradeProposals(agreed?.proposals ?? [], unlisted);
  const apiUrlsByStake = new Map((directory?.rows ?? []).flatMap((row) =>
    row.stakeId === null ? [] : [[row.stakeId, row.apiUrl] as const]));
  const context = { height: upgrade?.height ?? 0, now: new Date(), locale, t, apiUrlsByStake,
    guardianEndHeight: upgrade?.guardianEndHeight ?? null };
  return <section class="status-section upgrade-proposals-section">
    <h2>{t('statusPage.upgrades.title')}</h2>
    {agreed === null && <p class="demo-note">{t('statusPage.upgrades.unavailable')}</p>}
    {agreed?.disagreement === true && <p class="status-data-error" role="alert">
      {t('statusPage.upgrades.disagreement', { count: agreed.comparedNodeCount })}
    </p>}
    {agreed !== null && agreed.malformedNodeCount > 0 && <p class="status-data-error">
      {t('statusPage.upgrades.malformedLists', { count: agreed.malformedNodeCount })}
    </p>}
    {agreed !== null && agreed.comparedNodeCount < agreed.agreeingNodeCount && <p class="node-list-note">
      {t('statusPage.upgrades.partialLists', { compared: agreed.comparedNodeCount,
        agreeing: agreed.agreeingNodeCount })}
    </p>}
    {/* Never "no proposal" while the nodes disagree: the agreed list is then only what they have in common. */}
    {agreed !== null && !agreed.disagreement && shown.length === 0 && <p class="demo-note">
      {t('statusPage.upgrades.none')}
    </p>}
    {shown.length > 0 && <ul class="upgrade-proposal-list">
      {shown.map((proposal) => <ProposalCard key={proposal.id} proposal={proposal}
        cells={upgradeProposalCells(proposal, context)} t={t} />)}
    </ul>}
    {notShownCount > 0 && <p class="node-list-note">
      {t('statusPage.upgrades.notShown', { count: notShownCount.toLocaleString(locale) })}
    </p>}
    <details class="upgrade-proposals-help">
      <summary>{t('statusPage.upgrades.helpTitle')}</summary>
      {upgradeHelpParagraphs(ACTIVE_NETWORK, locale, t).map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
    </details>
  </section>;
}
