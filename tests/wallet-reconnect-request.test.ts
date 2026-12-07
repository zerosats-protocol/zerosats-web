import { describe, expect, it } from 'vitest';
import { requestWalletReconnect, subscribeToWalletReconnect } from '../src/wallet/wallet-reconnect-request';

describe('wallet reconnect request', () => {
  it('notifies both header and account controls after one subscriber unmounts', () => {
    const calls: string[] = [];
    const stopHeader = subscribeToWalletReconnect(() => calls.push('header'));
    const stopAccount = subscribeToWalletReconnect(() => calls.push('account'));
    requestWalletReconnect();
    stopAccount();
    requestWalletReconnect();
    expect(calls).toEqual(['header', 'account', 'header']);
    stopHeader();
  });
});
