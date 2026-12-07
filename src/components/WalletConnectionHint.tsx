import { useEffect, useState } from 'preact/hooks';
import type { Translator } from '../pages/page-types';
import {
  isWalletConnectionPending, subscribeToCurrentWalletConnectionPending,
} from '../wallet/wallet-connection-state';

export function WalletConnectionHintText({ connecting, t }: { connecting: boolean; t: Translator }) {
  return connecting
    ? <p class="wallet-connection-hint" role="status">{t('wallet.signingHint')}</p>
    : null;
}

export function WalletConnectionHint({ t }: { t: Translator }) {
  const [connecting, setConnecting] = useState(isWalletConnectionPending);
  useEffect(() => subscribeToCurrentWalletConnectionPending(setConnecting), []);
  return <WalletConnectionHintText connecting={connecting} t={t} />;
}
