import { useEffect, useState } from 'preact/hooks';
import type { ZsatApi } from '../api/types';
import type { Translator } from '../pages/page-types';
import { formatAtomicZsat } from '../market/format-atomic-zsat';
import { getWalletSession, subscribeToCurrentWalletValue } from '../wallet/wallet-connection-state';
import { getNodeWallet } from '../wallet/node-wallet';
import { useNodeBalance } from '../wallet/use-node-balance';
import { BalanceReadFailure } from './BalanceReadFailure';
import type { ApiBalance } from '../api/types';
import { isWalletBalanceVisible, subscribeToCurrentWalletBalanceVisibility } from '../wallet/wallet-balance-visibility';

function connectedAddress(): string {
  return getWalletSession()?.bitcoinAddress ?? getNodeWallet()?.account.address ?? '';
}

export function pendingClaimDetails(balance: ApiBalance | null, locale: string): {
  amount: string;
  vouchers: string;
} | null {
  const pendingAtomic = balance?.pendingAtomic ?? 0n;
  const vouchers = balance?.pendingVoucherCount ?? 0n;
  if (pendingAtomic === 0n && vouchers === 0n) return null;
  return {
    amount: formatAtomicZsat(pendingAtomic.toString(), undefined, locale),
    vouchers: vouchers.toLocaleString(locale),
  };
}

export function visiblePendingClaimDetails(
  details: NonNullable<ReturnType<typeof pendingClaimDetails>>,
  visible: boolean,
): NonNullable<ReturnType<typeof pendingClaimDetails>> {
  return visible ? details : { amount: '••••••', vouchers: '••••••' };
}

export function HomePendingClaim(props: {
  api: ZsatApi;
  dataVersion: number;
  locale: string;
  t: Translator;
  // Absent while claiming is not open yet.
  onClaim?: () => void;
}) {
  const [address, setAddress] = useState(connectedAddress);
  const [visible, setVisible] = useState(isWalletBalanceVisible);
  const balanceRead = useNodeBalance(props.api, address, props.dataVersion);
  const { balance } = balanceRead;
  useEffect(() => subscribeToCurrentWalletValue(connectedAddress, setAddress), []);
  useEffect(() => subscribeToCurrentWalletBalanceVisibility(setVisible), []);
  const details = pendingClaimDetails(balance, props.locale);
  if (!address) return null;
  if (!details) return <BalanceReadFailure state={balanceRead} t={props.t} />;
  return <div class="home-pending-claim" role="status">
    {/* Hidden balances get a sentence without placeholder dots; the claim is this page's main action. */}
    <span>{visible ? props.t('home.pendingClaim', details) : props.t('home.pendingClaimHidden')}</span>
    {props.onClaim && <button class="button button-primary" onClick={props.onClaim}>
      {props.t('home.claimMine')}<span aria-hidden="true">↗</span>
    </button>}
    <BalanceReadFailure state={balanceRead} t={props.t} />
  </div>;
}
