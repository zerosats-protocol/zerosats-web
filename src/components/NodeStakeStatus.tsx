import type { Translator } from '../pages/page-types';
import type { UnstakeDelayCopy } from '../node/unstake-delay';

export function NodeStakeStatus({ t, count, amount, elapsed, required, progress, unstakeDelay }: {
  t: Translator;
  unstakeDelay: UnstakeDelayCopy | null;
  count: number;
  amount: string;
  elapsed: number;
  required: number;
  progress: string;
}) {
  return <section class="market-panel node-run node-stake-status">
    <h2>{t('node.myStakeStatus')}</h2>
    <div class="fee-row"><span>{t('node.myStakeNodes')}</span><strong>{count}</strong></div>
    <div class="fee-row"><span>{t('node.myStakeAmount')}</span><strong>{amount} ZSAT</strong></div>
    <div class="fee-row"><span>{t('node.openingWarmup')}</span><strong>{elapsed} / {required}</strong></div>
    <div class="fee-row"><span>{t('node.unstakeDelay')}</span>
      <strong>{unstakeDelay ? t('node.unstakeDelayValue', unstakeDelay) : '—'}</strong></div>
    <div class="fee-row"><span>{t('node.unstakeProgress')}</span><strong>{progress}</strong></div>
  </section>;
}
