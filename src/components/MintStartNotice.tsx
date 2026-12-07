import type { MintStartState } from '../mint/mint-start';
import { formatApproximateWait } from '../mint/format-approximate-wait';
import type { Translator } from '../pages/page-types';

export function MintStartNotice({ state, locale, t }: { state: MintStartState; locale: string; t: Translator }) {
  if (state.status === 'open') return null;
  if (state.status === 'unannounced') return <p role="status">{t('mint.startUnannounced')}</p>;
  const time = formatApproximateWait(state.blocksLeft, t);
  return <p role="status">{t('mint.startWaiting', { blocks: state.blocksLeft.toLocaleString(locale), time })}</p>;
}
