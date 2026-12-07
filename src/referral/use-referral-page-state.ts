import { useOwnReferralCode } from './use-own-referral-code';
import { useReferralBindingStatus } from './use-referral-binding-status';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { shouldBlockReferralBinding } from './referral-binding';
import { useReferralCode } from './use-referral-code';
import { getNodeWallet } from '../wallet/node-wallet';
import { useEffect, useState } from 'preact/hooks';
import { subscribeToCurrentWalletValue } from '../wallet/wallet-connection-state';

export function useReferralPageState(network: ZsatNetwork) {
  const referral = useReferralCode(network);
  const [walletAddress, setWalletAddress] = useState(() => getNodeWallet()?.account.address ?? '');
  useEffect(() => subscribeToCurrentWalletValue(() => getNodeWallet()?.account.address ?? '', setWalletAddress), []);
  const bindingStatus = useReferralBindingStatus(referral.code, walletAddress, network);
  const ownCode = useOwnReferralCode(referral.code, network);
  const buyBlocked = shouldBlockReferralBinding('BUY', bindingStatus, referral.code);
  return { ...referral, bindingStatus, ownCode, buyBlocked };
}
