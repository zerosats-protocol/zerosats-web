import { subscribeWithCurrentValue } from './wallet-connection-state';

let visible = false;
const listeners = new Set<(visible: boolean) => void>();

export function isWalletBalanceVisible(): boolean {
  return visible;
}

export function setWalletBalanceVisible(nextVisible: boolean): void {
  if (visible === nextVisible) return;
  visible = nextVisible;
  for (const listener of listeners) listener(visible);
}

export function subscribeToWalletBalanceVisibility(listener: (visible: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function subscribeToCurrentWalletBalanceVisibility(listener: (visible: boolean) => void): () => void {
  return subscribeWithCurrentValue(isWalletBalanceVisible, subscribeToWalletBalanceVisibility, listener);
}
