import { describe, expect, it } from 'vitest';
import { disconnectOnWalletLiveness } from '../src/components/WalletLivenessNotice';
import { getWalletSession, setWalletSession } from '../src/wallet/wallet-connection-state';

describe('wallet liveness teardown', () => {
  it('clears an extension session on an account change', async () => {
    setWalletSession({ kind: 'extension', bitcoinAddress: 'tb1p-example' });
    await disconnectOnWalletLiveness('account-changed');
    expect(getWalletSession()).toBeNull();
  });

  it('keeps an extension session when the wallet is locked', async () => {
    setWalletSession({ kind: 'extension', bitcoinAddress: 'tb1p-example' });
    await disconnectOnWalletLiveness('locked');
    expect(getWalletSession()).toEqual({ kind: 'extension', bitcoinAddress: 'tb1p-example' });
  });

  it('keeps the session when the wallet still reports the account', async () => {
    setWalletSession({ kind: 'extension', bitcoinAddress: 'tb1p-example' });
    await disconnectOnWalletLiveness('ok');
    expect(getWalletSession()).toEqual({ kind: 'extension', bitcoinAddress: 'tb1p-example' });
  });
});
