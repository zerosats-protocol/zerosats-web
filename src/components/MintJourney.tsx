import type { NetworkStage } from '../node/snapshot-types';
import type { Translator } from '../pages/page-types';

type MintJourneyProps = {
  stage: NetworkStage;
  t: Translator;
  phaseTwoOpen?: boolean;
  onOpenStatus: () => void;
};


export function MintJourney({ stage, t, phaseTwoOpen = true, onOpenStatus }: MintJourneyProps) {
  // Before phase two the market is not being prepared: the step after the mint is "not open yet".
  const phases: NetworkStage[] = phaseTwoOpen ? ['mint', 'premarket', 'market'] : ['mint', 'market'];
  const shown = !phaseTwoOpen && stage === 'premarket' ? 'market' : stage;
  return <section class="mint-journey" aria-label={t('mint.phaseFlow')}>
    <div class="mint-journey-heading">
      <span class="eyebrow-muted">{t('mint.phaseFlow')}</span>
      <button class="text-link" type="button" onClick={onOpenStatus}>
        {t('statusPage.title')}<span aria-hidden="true">↗</span>
      </button>
    </div>
    <ol>
      {phases.map((phase, index) => <li key={phase}
        class={shown === phase ? 'active' : ''}
        aria-current={shown === phase ? 'step' : undefined}>
        <span class="mono">0{index + 1}</span>
        <strong>{phase === 'mint' || phaseTwoOpen ? t(`stage.${phase}`) : t('launchPhase.closed')}</strong>
      </li>)}
    </ol>
    <p>{t(phaseTwoOpen ? 'mint.phaseFlowNote' : 'launchPhase.body')}</p>
  </section>;
}
