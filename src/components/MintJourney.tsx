import type { NetworkStage } from '../node/snapshot-types';
import type { Translator } from '../pages/page-types';

type MintJourneyProps = {
  stage: NetworkStage;
  t: Translator;
  onOpenStatus: () => void;
};

const phases: NetworkStage[] = ['mint', 'premarket', 'market'];

export function MintJourney({ stage, t, onOpenStatus }: MintJourneyProps) {
  return <section class="mint-journey" aria-label={t('mint.phaseFlow')}>
    <div class="mint-journey-heading">
      <span class="eyebrow-muted">{t('mint.phaseFlow')}</span>
      <button class="text-link" type="button" onClick={onOpenStatus}>
        {t('statusPage.title')}<span aria-hidden="true">↗</span>
      </button>
    </div>
    <ol>
      {phases.map((phase, index) => <li key={phase}
        class={stage === phase ? 'active' : ''}
        aria-current={stage === phase ? 'step' : undefined}>
        <span class="mono">0{index + 1}</span>
        <strong>{t(`stage.${phase}`)}</strong>
      </li>)}
    </ol>
    <p>{t('mint.phaseFlowNote')}</p>
  </section>;
}
