import { estimateRemainingDays, getMintProgress, MINT_WINDOW_BLOCKS } from '../node/mint-progress';
import { ESTIMATED_MINUTES_PER_BLOCK, mintWindowEndHeight } from '../mint/mint-start';
import { formatApproximateWait } from '../mint/format-approximate-wait';
import { MAX_MINT_SHARES_PER_TX } from 'zerosats-validator/consensus/params';
import { getMintPricing } from '../mint/pricing';
import { getMintSoldShares } from '../mint/sold-shares';
import type { NodeSnapshot } from '../node/snapshot-types';
import type { Locale } from '../i18n';
import type { RegtestStatus } from '../wallet/regtest-client';
import type { Translator } from '../pages/page-types';

type MintProgressProps = {
  snapshot: NodeSnapshot;
  t: Translator;
  regtest?: RegtestStatus | null;
  locale?: Locale;
};

export function MintProgress({ snapshot, t, regtest, locale }: MintProgressProps) {
  const usesLocal = !!regtest?.connected && !!regtest.mint;
  const sold = getMintSoldShares(snapshot, regtest ?? null);
  const localStartHeight = regtest?.mintStartHeight;
  const localWindow = Math.max(
    0,
    localStartHeight === null || localStartHeight === undefined
      ? 0
      : (regtest?.mintEndHeight ?? 0) - localStartHeight,
  );
  const localRemaining = usesLocal
    ? Math.max(0, (regtest?.mintEndHeight ?? 0) - regtest!.height)
    : 0;
  const stagePricing = getMintPricing(sold, 0);
  const total = stagePricing.totalShares;
  const baseProgress = getMintProgress({
    ...snapshot,
    mintedShares: sold,
    totalShares: stagePricing.totalShares,
  });
  const mintWindowEnd = mintWindowEndHeight(snapshot.mintStartHeight, MINT_WINDOW_BLOCKS);
  const progress = usesLocal
    ? {
      soldPercent: total ? Math.min(100, Math.floor(sold * 100 / total)) : 0,
      timePercent: localWindow
        ? Math.min(100, Math.floor((localWindow - localRemaining) * 100 / localWindow))
        : 0,
      remainingBlocks: localRemaining,
      remainingDays: estimateRemainingDays(localRemaining),
    }
    : baseProgress;
  const ended = usesLocal ? !!regtest?.mintEnded : progress.remainingBlocks === 0;
  const endNote = sold >= total
    ? t('mint.endedBySale')
    : ended
      ? t('mint.endedByTime')
      : t('mint.endModesHint');

  return <section class="mint-progress" aria-label={t('home.endProgressTitle')}>
    <div class="mint-progress-heading">
      <div>
        <span class="eyebrow-muted">{t('home.endProgressTitle')}</span>
        <p>{endNote}</p>
      </div>
      <span class="first-condition">{t('common.firstCondition')}</span>
    </div>
    <div class="mint-progress-grid">
      <div class="mint-progress-item">
        <div class="mint-progress-label">
          <span>{t('mint.soldLabel')}</span>
          <strong>{progress.soldPercent}%</strong>
        </div>
        <div class="progress-track">
          <span style={{ width: `${progress.soldPercent}%` }} />
        </div>
        <div class="mint-progress-caption">
          {t('mint.stageProgress', {
            stage: stagePricing.stageView.currentStage,
            total: stagePricing.stageView.stages.length,
          })}
          {' · '}
          {t('mint.totalSold', { count: stagePricing.stageView.totalSold.toLocaleString(locale) })}
        </div>
      </div>
      <div class="mint-progress-item">
        <div class="mint-progress-label">
          <span>{t('mint.deadlineLabel')}</span>
          <strong>{progress.timePercent ?? '—'}{progress.timePercent === null ? '' : '%'}</strong>
        </div>
        <div class="progress-track">
          <span style={{ width: `${progress.timePercent}%` }} />
        </div>
        <div class="mint-progress-caption">
          {progress.remainingBlocks === null ? t('mint.startUnannounced') : t('mint.blocksRemaining', {
            blocks: progress.remainingBlocks.toLocaleString(locale),
            time: formatApproximateWait(progress.remainingBlocks, t),
          })}
        </div>
      </div>
    </div>
    <p class="mint-window-note">
      {t('mint.maxUnits', { count: MAX_MINT_SHARES_PER_TX })}
      {' · '}{t('mint.timeWindow', {
        blocks: MINT_WINDOW_BLOCKS.toLocaleString(locale),
        duration: formatMintWindow(MINT_WINDOW_BLOCKS, locale ?? 'en', t),
      })}
      {mintWindowEnd !== null && ` · ${t('mint.windowEndsAt', { height: mintWindowEnd.toLocaleString(locale) })}`}
    </p>
  </section>;
}

export function formatMintWindow(blocks: number, locale: string, t: Translator): string {
  const days = blocks / (24 * 60 / ESTIMATED_MINUTES_PER_BLOCK);
  if (Number.isInteger(days)) return t('mint.windowDays', { days });
  const hours = Math.round(blocks * ESTIMATED_MINUTES_PER_BLOCK / 60);
  return t('mint.windowHours', { hours: hours.toLocaleString(locale) });
}

export function Metric({ label, value }: { label: string; value: string | number }) {
  return <div class="metric">
    <span>{label}</span>
    <strong>{value}</strong>
  </div>;
}
