import { getMintPricing } from '../mint/pricing';
import { getPluralCategory } from '../i18n';
import type { Translator } from '../pages/page-types';
import { formatSensitiveIdentifier } from '../format/sensitive-identifier';

type MintStagePricesProps = {
  soldShares: number;
  locale: string;
  t: Translator;
};

export function MintStagePrices({ soldShares, locale, t }: MintStagePricesProps) {
  const pricing = getMintPricing(soldShares, 0);
  const currentStage = pricing.currentStage;

  return <section class="mint-stage-card" aria-label={t('mint.stagePricesTitle')}>
    <div class="mint-stage-current">
      <span class="eyebrow-muted">
        {t('mint.stageProgress', {
          stage: pricing.stageView.currentStage,
          total: pricing.stageView.stages.length,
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
      {pricing.nextStage && <span>
        {t('mint.nextStagePrice', {
          priceSatsPerZsat: pricing.nextStage.priceSatsPerZsat.toLocaleString(locale),
          priceSatsPerShare: pricing.nextStage.priceSatsPerShare.toLocaleString(locale),
        })}
      </span>}
      {!pricing.nextStage && <span>{t('mint.finalStage')}</span>}
    </div>
    <details class="mint-stage-ladder">
      <summary>{t('mint.stagePricesTitle')}</summary>
      <ol>
        {pricing.stageView.stages.map((stage) => {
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
