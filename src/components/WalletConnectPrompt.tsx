import { useEffect, useState } from 'preact/hooks';
import type { Translator } from '../pages/page-types';
import { isNodeDataSource } from '../api/node-data-source';
import { isWalletConnected, subscribeToCurrentWalletConnection } from '../wallet/wallet-connection-state';
import { requestWalletReconnect } from '../wallet/wallet-reconnect-request';

// Nodes mode reads the wallet's own records with its keys: without a wallet there is nothing to read, not an error.
export function useWalletNeeded(): boolean {
  const [walletConnected, setWalletConnected] = useState(isWalletConnected);
  useEffect(() => subscribeToCurrentWalletConnection(setWalletConnected), []);
  return isNodeDataSource && !walletConnected;
}

// A page whose action needs the wallet asks for it in place, next to the explanation.
export function WalletConnectPrompt({ t, messageKey }: { t: Translator; messageKey: string }) {
  return <div class="inline-result wallet-connect-prompt" role="status">
    <p>{t(messageKey)}</p>
    <button class="button button-primary" onClick={requestWalletReconnect}>{t('wallet.connect')}</button>
  </div>;
}
