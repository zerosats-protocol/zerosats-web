import { ACTIVE_NETWORK, type ZsatNetwork } from '../node/network';
import type { Translator } from '../pages/page-types';

// The line above every page of the rehearsal network: its coins have no value.
export function RehearsalNotice({ t, network = ACTIVE_NETWORK }: { t: Translator; network?: ZsatNetwork }) {
  if (network !== 'rehearsal') return null;
  return <p class="rehearsal-notice" role="note">{t('network.rehearsalNotice')}</p>;
}
