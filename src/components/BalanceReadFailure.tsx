import type { Translator } from '../pages/page-types';

// Nineteenth review L-2: a page that uses the wallet balance says when it could not be read, or is withheld while the
// nodes disagree, instead of showing nothing or an old balance without a word (HomePendingClaim, MintEndedResults,
// NodePage; BalanceScanState says the same on the transfer and market pages).
export function BalanceReadFailure({ state, t }: {
  state: { scanFailed: boolean; nodesDisagree: boolean }; t: Translator;
}) {
  if (state.nodesDisagree) return <p class="inline-result" role="alert">{t('errors.nodesDisagree')}</p>;
  if (state.scanFailed) return <p class="inline-result" role="status">{t('errors.noteScanUnavailable')}</p>;
  return null;
}
