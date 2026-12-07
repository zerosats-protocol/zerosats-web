import { approximateWait, ESTIMATED_MINUTES_PER_BLOCK } from './mint-start';
import type { Translator } from '../pages/page-types';

export function formatApproximateWait(blocks: number, t: Translator): string {
  const wait = approximateWait(blocks * ESTIMATED_MINUTES_PER_BLOCK);
  if (wait.unit === 'minutes') return t('mint.approxMinutes', { minutes: wait.value });
  if (wait.unit === 'hours') return t('mint.approxHours', { hours: wait.value });
  return t('mint.approxDays', { days: wait.value });
}
