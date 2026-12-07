import { ACTIVE_NETWORK } from '../node/network';
import { mintStartHeight } from '../node/network-params';
import { waitingForStartMessage } from '../mint/mint-start';
import type { Translator } from '../pages/page-types';

// The line above the page while the node data cannot be read: syncing, waiting for the mint start (with the tip),
// the nodes disagreeing, offline or a protocol mismatch field.
export function ProtocolWarning(props: { warning: string; waitingTipHeight: number | null; t: Translator }) {
  const { warning, waitingTipHeight, t } = props;
  const quiet = warning === 'NODE_SYNCING' || warning === 'NODE_WAITING_FOR_START';
  return <p class="inline-result" role={quiet ? 'status' : 'alert'}>
    {warning === 'NODE_SYNCING'
      ? t('network.nodeSyncing')
      : warning === 'NODE_WAITING_FOR_START'
      ? t(...waitingForStartMessage(waitingTipHeight, mintStartHeight(ACTIVE_NETWORK)))
      : warning === 'NODE_DISAGREEMENT'
      ? t('errors.nodesDisagree')
      : warning === 'OFFLINE'
      ? t('network.offlineWarning')
      : t('network.protocolWarning', { field: warning })}
  </p>;
}
