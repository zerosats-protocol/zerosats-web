import { getMintPricing } from '../mint/pricing';
import { getPluralCategory } from '../i18n';
import type { Translator } from '../pages/page-types';
import { formatSensitiveIdentifier } from '../format/sensitive-identifier';
import { ACTIVE_NETWORK } from '../node/network';
import type { NodeSnapshot } from '../node/snapshot-types';

type MintStagePricesProps = {
  soldShares: number;
  // The nodes' MINT referral mode and stage table (snapshot.mintReferralMode, snapshot.mintStages).
  mode?: NodeSnapshot['mintReferralMode'];
  nodeStages?: NodeSnapshot['mintStages'];
  network?: typeof ACTIVE_NETWORK;
  locale: string;
  t: Translator;
};

export function MintStagePrices(props: MintStagePricesProps) {
  const { soldShares, mode, nodeStages, network = ACTIVE_NETWORK, locale, t } = props;
  const pricing = getMintPricing(soldShares, 0, mode);
  // On regtest, whose nodes may run either MINT rule, the table one node serves (/mint/stage) when it serves one; on
  // signet and mainnet, which fix their rule, and in demo builds, the validator's own schedule, as before the MINT
  // referral modes (twenty-fifth review L-5: one node's answer is not checked against another's).
  const stages = network === 'regtest' && nodeStages?.length === pricing.stageView.stages.length
    ? nodeStages : pricing.stageView.stages;
  const currentStage = stages[pricing.stageView.currentStage - 1];
  const nextStage = stages[pricing.stageView.currentStage];

  return <section class="mint-stage-card" aria-label={t('mint.stagePricesTitle')}>
    <div class="mint-stage-current">
      <span class="eyebrow-muted">
        {t('mint.stageProgress', {
          stage: pricing.stageView.currentStage,
          total: stages.length,
        })}
      </span>
      <strong>
        {currentStage.priceSatsPerZsat.toLocaleString(locale)} sats/ZSAT
        {' · '}
        {t('mint.pricePerShare', {
          priceSatsPerShare: currentStage.priceSatsPerShare.toLocaleString(locale),
        })}
      </strong>
      <span>
        {t(`mint.stageRemaining.${getPluralCategory(locale, pricing.remainingShares)}`, {
          count: pricing.remainingShares.toLocaleString(locale),
        })}
      </span>
      {nextStage && <span>
        {t('mint.nextStagePrice', {
          priceSatsPerZsat: nextStage.priceSatsPerZsat.toLocaleString(locale),
          priceSatsPerShare: nextStage.priceSatsPerShare.toLocaleString(locale),
        })}
      </span>}
      {!nextStage && <span>{t('mint.finalStage')}</span>}
    </div>
    <details class="mint-stage-ladder">
      <summary>{t('mint.stagePricesTitle')}</summary>
      <ol>
        {stages.map((stage) => {
          const soldOut = pricing.stageView.totalSold >= stage.stage * pricing.stageShares;
          const isCurrent = !soldOut && stage.stage === pricing.stageView.currentStage;

          return <li
            key={stage.stage}
            class={soldOut ? 'is-sold-out' : isCurrent ? 'is-current' : ''}
            aria-current={isCurrent ? 'step' : undefined}
          >
            <span>{stage.stage}</span>
            <span>{stage.priceSatsPerZsat.toLocaleString(locale)} sats/ZSAT</span>
            <span>{t('mint.pricePerShare', {
              priceSatsPerShare: stage.priceSatsPerShare.toLocaleString(locale),
            })}</span>
          </li>;
        })}
      </ol>
    </details>
  </section>;
}
