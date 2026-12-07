import type { DerivedWallet } from './key-derivation';

let activeDerivedWallet: DerivedWallet | null = null;

export function getActiveDerivedWallet(): DerivedWallet | null {
  return activeDerivedWallet;
}

export function setActiveDerivedWallet(wallet: DerivedWallet): void {
  activeDerivedWallet = wallet;
}

export function clearActiveDerivedWallet(): void {
  activeDerivedWallet = null;
}
