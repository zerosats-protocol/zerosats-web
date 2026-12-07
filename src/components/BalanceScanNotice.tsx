import { useEffect, useState } from 'preact/hooks';
import type { ZsatApi } from '../api/types';
import { isNodeDataSource } from '../api/node-data-source';
import type { Translator } from '../pages/page-types';
import { getNodeWallet } from '../wallet/node-wallet';
import { secondNodeRequired } from '../wallet/second-node-rule';
import { useNodeBalance } from '../wallet/use-node-balance';
import { getWalletSession, subscribeToCurrentWalletValue } from '../wallet/wallet-connection-state';

// Seventeenth review (hung node): the transfer and market pages showed no balance while the scan ran or failed, and
// nothing said that spends wait while only one node vouches for the balance; with the send button disabled, the
// SINGLE_NODE_SPEND_BLOCKED message was never seen. This says which of those holds.
export function BalanceScanState({ state, t }: { state: ReturnType<typeof useNodeBalance>; t: Translator }) {
  if (!isNodeDataSource) return null;
  if (state.nodesDisagree) return <p class="inline-result" role="alert">{t('errors.nodesDisagree')}</p>;
  if (state.scanFailed) return <p class="inline-result" role="status">{t('errors.noteScanUnavailable')}</p>;
  if (state.loading) return <p class="inline-result" role="status">{t('wallet.balanceReading')}</p>;
  if (!state.balance?.scanRootUnchecked || !secondNodeRequired()) return null;
  return <p class="inline-result" role="status">{t('wallet.balanceOneNode')} {t('wallet.spendsWaitOneNode')}</p>;
}

function connectedAddress(): string {
  return getWalletSession()?.bitcoinAddress ?? getNodeWallet()?.account.address ?? '';
}

// The same, for a page that does not read the balance through useNodeBalance itself (the market page). Its read shares
// the page's wallet scan (node-wallet-balance.ts), so it costs no scan of its own.
export function BalanceScanNotice({ api, dataVersion, t }: { api: ZsatApi; dataVersion: number; t: Translator }) {
  const [address, setAddress] = useState(connectedAddress);
  useEffect(() => subscribeToCurrentWalletValue(connectedAddress, setAddress), []);
  const state = useNodeBalance(api, address, dataVersion);
  return address ? <BalanceScanState state={state} t={t} /> : null;
}
