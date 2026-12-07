import { describe, expect, it } from 'vitest';
import {
  isWalletBalanceVisible, setWalletBalanceVisible, subscribeToWalletBalanceVisibility,
} from '../src/wallet/wallet-balance-visibility';

describe('shared wallet balance visibility', () => {
  it('starts hidden and publishes the same visibility to all subscribers', () => {
    setWalletBalanceVisible(false);
    const first: boolean[] = [];
    const second: boolean[] = [];
    const stopFirst = subscribeToWalletBalanceVisibility((visible) => first.push(visible));
    const stopSecond = subscribeToWalletBalanceVisibility((visible) => second.push(visible));
    expect(isWalletBalanceVisible()).toBe(false);
    setWalletBalanceVisible(true);
    expect(first).toEqual([true]);
    expect(second).toEqual([true]);
    stopFirst();
    stopSecond();
    setWalletBalanceVisible(false);
  });
});
