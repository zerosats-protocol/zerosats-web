import { beforeEach, describe, expect, it } from 'vitest';
import { connectWallet, disconnectWallet } from '../src/wallet/connect-wallet';
import { getWalletSession, isWalletConnectionPending, setWalletConnected } from '../src/wallet/wallet-connection-state';
import { getWalletErrorMessageKey } from '../src/wallet/error-message-key';

describe('shared wallet connection', () => {
  it('uses the official origin warning for an unofficial signing origin', () => {
    expect(getWalletErrorMessageKey('UNOFFICIAL_ORIGIN')).toBe('wallet.officialOriginRequired');
  });
  beforeEach(() => setWalletConnected(false));

  it('connects the demo session once without claiming to have a Bitcoin address', async () => {
    const first = await connectWallet({
      isDev: false,
      isDemoBuild: true,
      connectRegtest: async () => { throw new Error('regtest must not be called'); },
    });
    const second = await connectWallet({
      isDev: false,
      isDemoBuild: true,
      connectRegtest: async () => { throw new Error('regtest must not be called'); },
    });

    expect(first).toEqual({ ok: true, kind: 'demo' });
    expect(second).toEqual(first);
    expect(getWalletSession()).toEqual({ kind: 'demo', bitcoinAddress: null });
  });

  it('clears the shared session when the account is disconnected', async () => {
    await connectWallet({
      isDev: false,
      isDemoBuild: true,
      connectRegtest: async () => { throw new Error('regtest must not be called'); },
    });
    disconnectWallet();
    expect(getWalletSession()).toBeNull();
  });

  it('keeps connection progress true until a pending wallet choice finishes', async () => {
    let finishRegtest: (() => void) | undefined;
    const pending = connectWallet({
      isDev: true,
      isDemoBuild: true,
      connectRegtest: () => new Promise((_resolve, reject) => {
        finishRegtest = () => reject(new Error('regtest unavailable'));
      }),
    });

    expect(isWalletConnectionPending()).toBe(true);
    finishRegtest!();
    expect(await pending).toEqual({ ok: true, kind: 'demo' });
    expect(isWalletConnectionPending()).toBe(false);
  });
});
