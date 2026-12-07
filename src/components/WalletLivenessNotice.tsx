import { useEffect, useState } from 'preact/hooks';
import type { Translator } from '../pages/page-types';
import { getNodeWallet } from '../wallet/node-wallet';
import { handleWalletLiveness, monitorWalletLiveness, type WalletLiveness } from '../wallet/wallet-liveness';
import {
  isWalletConnected,
  subscribeToCurrentWalletConnection,
} from '../wallet/wallet-connection-state';
import { requestWalletReconnect } from '../wallet/wallet-reconnect-request';
import { monitorWalletSessionIdle } from '../wallet/wallet-session-idle';

// connect-wallet is loaded on demand so the wallet adapters stay out of the entry bundle.
export function disconnectOnWalletLiveness(state: WalletLiveness): Promise<void> {
  let teardown: Promise<void> = Promise.resolve();
  handleWalletLiveness(state, () => {
    teardown = import('../wallet/connect-wallet').then(({ disconnectWallet }) => disconnectWallet());
  });
  return teardown;
}

export function WalletLivenessNotice(props: { t: Translator; onReconnect: () => void }) {
  const [connected, setConnected] = useState(isWalletConnected);
  const [state, setState] = useState<WalletLiveness | 'idle' | null>(null);
  useEffect(() => subscribeToCurrentWalletConnection(setConnected), []);
  useEffect(() => {
    if (!connected) return;
    setState(null);
    return monitorWalletSessionIdle(() => {
      setState('idle');
      void import('../wallet/connect-wallet').then(({ disconnectWallet }) => disconnectWallet());
    });
  }, [connected]);
  useEffect(() => {
    if (!connected) return;
    const wallet = getNodeWallet();
    if (!wallet) return;
    return monitorWalletLiveness(wallet.adapter, wallet.account.address, (nextState) => {
      setState(nextState === 'ok' || nextState === 'unknown' ? null : nextState);
      void disconnectOnWalletLiveness(nextState);
    });
  }, [connected]);
  if (state === 'locked') return <p class="inline-result" role="status">{props.t('wallet.lockedHint')}</p>;
  if (state !== 'idle' && state !== 'account-changed') return null;
  const key = state === 'idle' ? 'wallet.idleDisconnected' : 'errors.walletAccountChanged';
  const reconnect = () => {
    props.onReconnect();
    requestWalletReconnect();
  };
  return <p class="inline-result" role="alert">
    {props.t(key)}{' '}
    <button class="button button-quiet" onClick={reconnect}>{props.t('wallet.reconnect')}</button>
  </p>;
}
