import { useEffect, useRef, useState } from 'preact/hooks';
import { isNodeDataSource } from '../api/node-data-source';
import { ACTIVE_NETWORK } from '../node/network';
import { getNodeWallet } from '../wallet/node-wallet';
import type { OwnReferralSelection } from './load-own-referral-code';

export type OwnReferralCodeState = { code: string; loading: boolean; error: boolean;
  selection?: OwnReferralSelection };

// The loader is imported on demand: it pulls in key derivation, which stays out of the entry bundle.
export function useSelectedOwnReferralCode(enabled: boolean, dataVersion = 0): OwnReferralCodeState {
  const [state, setState] = useState<OwnReferralCodeState>({ code: '', loading: false, error: false });
  const previousWalletKey = useRef('');
  useEffect(() => {
    let active = true;
    const account = getNodeWallet()?.account;
    const walletKey = enabled && account ? `${account.address}:${account.publicKeyHex}` : '';
    if (walletKey !== previousWalletKey.current) {
      setState({ code: '', loading: enabled && isNodeDataSource, error: false });
    }
    previousWalletKey.current = walletKey;
    if (!enabled || !isNodeDataSource) return () => { active = false; };
    void import('./load-own-referral-code')
      .then(({ loadOwnReferralCode }) => loadOwnReferralCode(ACTIVE_NETWORK))
      .then((selection) => {
      if (active) setState({ code: selection?.code ?? '', selection, loading: false, error: false });
    }).catch(() => {
      if (active) setState({ code: '', loading: false, error: true });
    });
    return () => { active = false; };
  }, [enabled, dataVersion]);
  return state;
}
