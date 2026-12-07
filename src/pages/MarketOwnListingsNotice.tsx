import type { Translator } from './page-types';

export function MarketOwnListingsNotice({ visible, t }: { visible: boolean; t: Translator }) {
  if (!visible) return null;
  return <p class="market-disabled-note" role="status">{t('market.ownListingsReadRetrying')}</p>;
}
