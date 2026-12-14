import type { PageProps } from './page-types';
import type { OwnStake } from '../wallet/own-stakes';
import { getNodeWallet } from '../wallet/node-wallet';
import { defaultStakePayoutAddress } from '../wallet/stake-address';
import { getWalletSession, subscribeToCurrentWalletValue } from '../wallet/wallet-connection-state';
import type { TransactionOutput } from '../api/types';
import { atomicZsat } from '../market/atomic-zsat';

function connectedPayoutAddress(): string {
  return defaultStakePayoutAddress(getWalletSession()?.bitcoinAddress ?? getNodeWallet()?.account.address);
}

export function initialPayoutAddress(): string {
  return connectedPayoutAddress();
}

export function nextPayoutAddress(current: string, connected: string, edited: boolean): string {
  return edited ? current : defaultStakePayoutAddress(connected);
}

export function subscribePayoutAddress(onAddress: (connected: string) => void): () => void {
  return subscribeToCurrentWalletValue(connectedPayoutAddress, onAddress);
}

export function nodePublicKeyErrorVisible(value: string, error: string | null): boolean {
  return value.trim().length > 0 && error !== null;
}

export function stakeAmountHelp(minimum: string, available: string | null, t: PageProps['t']): string {
  return available === null ? t('node.stakeAmountWaiting', { minimum })
    : t('node.stakeAmountHelp', { minimum, available });
}

export function showUnstakeCard(ownStake: OwnStake | null): ownStake is OwnStake {
  return ownStake !== null;
}

// The UNSTAKE confirmation shows the stake it returns, from the agreed stake record (Fable re-review 2026-11-25);
// the transaction path compares it with that record again (node-unstake.ts). A record without an amount shows none,
// and the UNSTAKE is then refused rather than sent unconfirmed.
export function unstakeReturnOutputs(stake: OwnStake, t: PageProps['t']): TransactionOutput[] {
  if (stake.stakeAtomic === null) return [];
  const label = t('node.unstakeReturned');
  return [{ destination: label, destinationKind: 'label', amount: atomicZsat(BigInt(stake.stakeAtomic)),
    unit: 'ZSAT', purpose: label }];
}
