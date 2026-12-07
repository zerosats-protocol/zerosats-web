import { useEffect } from 'preact/hooks';
import { subscribeToWalletReconnect } from '../wallet/wallet-reconnect-request';

export function WalletReconnectTrigger(props: { onConnect: () => void }) {
  useEffect(() => {
    return subscribeToWalletReconnect(props.onConnect);
  }, [props.onConnect]);
  return null;
}
