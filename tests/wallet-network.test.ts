import { afterEach, describe, expect, it, vi } from 'vitest';
import { OkxAdapter, UnisatAdapter, WalletNetworkSwitchError, discoverWallets } from '../src/wallet/adapters';

describe('wallet network selection', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not switch UniSat when it is already on the app chain', async () => {
    let switchCalls = 0;
    const adapter = new UnisatAdapter({
      async requestAccounts() { return ['tb1q-account']; },
      async getChain() { return { enum: 'BITCOIN_SIGNET' }; },
      async switchChain() { switchCalls += 1; return { enum: 'BITCOIN_MAINNET' }; },
    });
    await adapter.ensureNetwork?.('signet');
    expect(switchCalls).toBe(0);
    expect(await adapter.connect()).toEqual({ address: 'tb1q-account' });
  });

  it('switches UniSat to the requested enum before connecting', async () => {
    const calls: string[] = [];
    const adapter = new UnisatAdapter({
      async requestAccounts() { calls.push('connect'); return ['tb1q-account']; },
      async getChain() { return { enum: 'BITCOIN_MAINNET' }; },
      async switchChain(chain) {
        calls.push(chain);
        return { enum: chain };
      },
    });
    await adapter.ensureNetwork?.('signet');
    await adapter.connect();
    expect(calls).toEqual(['BITCOIN_SIGNET', 'connect']);
  });

  it('reports a refused switch before requesting accounts', async () => {
    let connectCalls = 0;
    const adapter = new UnisatAdapter({
      async requestAccounts() { connectCalls += 1; return ['bc1q-account']; },
      async getChain() { return { enum: 'BITCOIN_MAINNET' }; },
      async switchChain() { throw new Error('User rejected'); },
    });
    await expect(adapter.ensureNetwork?.('signet'))
      .rejects.toBeInstanceOf(WalletNetworkSwitchError);
    expect(connectCalls).toBe(0);
  });

  it('selects the OKX Signet provider for a Signet app', () => {
    const mainnet = { async connect() { return [{ address: 'bc1q-main' }]; } };
    const signet = { async connect() { return [{ address: 'tb1q-signet' }]; } };
    vi.stubGlobal('window', { unisat: undefined, okxwallet: { bitcoin: mainnet, bitcoinSignet: signet } });
    const adapter = discoverWallets('signet').find((wallet) => wallet.id === 'okx');
    if (!adapter) throw new Error('OKX Signet provider was not discovered.');
    expect(adapter).toBeInstanceOf(OkxAdapter);
    return expect(adapter.connect()).resolves.toEqual({ address: 'tb1q-signet' });
  });

  it('skips UniSat network checks on regtest', async () => {
    let chainCalls = 0;
    const adapter = new UnisatAdapter({
      async requestAccounts() { return ['bcrt1q-account']; },
      async getChain() { chainCalls += 1; return { enum: 'BITCOIN_MAINNET' }; },
    });
    await adapter.ensureNetwork?.('regtest');
    expect(chainCalls).toBe(0);
  });
  it('refuses a signet connect when an older UniSat can only say "testnet" (that is testnet3, not signet)', async () => {
    let switchCalls = 0;
    const adapter = new UnisatAdapter({
      async requestAccounts() { return ['tb1q-account']; },
      async getNetwork() { return 'testnet'; },
      async switchNetwork() { switchCalls += 1; return 'testnet'; },
    });
    await expect(adapter.ensureNetwork?.('signet')).rejects.toBeInstanceOf(WalletNetworkSwitchError);
    expect(switchCalls).toBe(0);
  });

  it('accepts an older UniSat on livenet for a mainnet app', async () => {
    const adapter = new UnisatAdapter({
      async requestAccounts() { return ['bc1p-account']; },
      async getNetwork() { return 'livenet'; },
    });
    await expect(adapter.ensureNetwork?.('mainnet')).resolves.toBeUndefined();
  });
});
