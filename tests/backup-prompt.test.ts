import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasBackupAcknowledgement, recordBackupAcknowledgement } from '../src/wallet/backup-ack';
import {
  abandonBackupPrompt, answerBackupPrompt, failBackupPrompt, requestBackupAcknowledgement, subscribeToBackupPrompt,
  walletDisplayName,
} from '../src/wallet/backup-prompt-state';

const ADDRESS = 'tb1pe66kxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx2m';

function installStorage(): Map<string, string> {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
  });
  return store;
}

describe('backup acknowledgement flag', () => {
  let store: Map<string, string>;
  beforeEach(() => { store = installStorage(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('is absent until recorded, and is kept per network and per address', () => {
    expect(hasBackupAcknowledgement('signet', ADDRESS)).toBe(false);
    recordBackupAcknowledgement('signet', ADDRESS);
    expect(hasBackupAcknowledgement('signet', ADDRESS)).toBe(true);
    expect(hasBackupAcknowledgement('signet', ADDRESS.toUpperCase())).toBe(true);
    expect(hasBackupAcknowledgement('mainnet', ADDRESS)).toBe(false);
    expect(hasBackupAcknowledgement('signet', `${ADDRESS}x`)).toBe(false);
  });

  it('stores only the flag: no key, no signature', () => {
    recordBackupAcknowledgement('signet', ADDRESS);
    expect([...store.entries()]).toEqual([[`zerosats.backupAcknowledged.signet.${ADDRESS}`, '1']]);
  });

  it('treats blocked storage as not acknowledged', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    });
    expect(hasBackupAcknowledgement('signet', ADDRESS)).toBe(false);
    expect(() => recordBackupAcknowledgement('signet', ADDRESS)).not.toThrow();
  });
});

describe('backup prompt request', () => {
  it('shows the wallet and address, and resolves true only when acknowledged', async () => {
    const seen: Array<unknown> = [];
    const stop = subscribeToBackupPrompt((request) => seen.push(request));
    const answer = requestBackupAcknowledgement({ walletName: 'UniSat', address: ADDRESS });
    expect(seen.at(-1)).toEqual({ walletName: 'UniSat', address: ADDRESS });
    answerBackupPrompt(true);
    await expect(answer).resolves.toBe(true);
    expect(seen.at(-1)).toBeNull();
    stop();
  });

  it('resolves false when dismissed, and when a newer request replaces it', async () => {
    const first = requestBackupAcknowledgement({ walletName: 'UniSat', address: ADDRESS });
    answerBackupPrompt(false);
    await expect(first).resolves.toBe(false);
    const replaced = requestBackupAcknowledgement({ walletName: 'UniSat', address: ADDRESS });
    const second = requestBackupAcknowledgement({ walletName: 'OKX Wallet', address: ADDRESS });
    await expect(replaced).resolves.toBe(false);
    answerBackupPrompt(true);
    await expect(second).resolves.toBe(true);
  });

  // Round 4 of the Fable review: a dialog that could not load is not a decline.
  it('resolves "unavailable" when the dialog could not load; connecting then adds no "declined"', async () => {
    const answer = requestBackupAcknowledgement({ walletName: 'UniSat', address: ADDRESS });
    failBackupPrompt();
    await expect(answer).resolves.toBe('unavailable');
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('src/wallet/connect-wallet.ts', 'utf8'))
      .toContain("if (acknowledged === 'unavailable') return { ok: false, messageKey: '' };");
  });

  it('names the supported wallets', () => {
    expect(walletDisplayName('unisat')).toBe('UniSat');
    expect(walletDisplayName('okx')).toBe('OKX Wallet');
  });
});

describe('backup prompt lifetime', () => {
  it('abandoning a pending prompt resolves it false, so the connect flow never hangs', async () => {
    const pending = requestBackupAcknowledgement({ walletName: 'UniSat', address: ADDRESS });
    abandonBackupPrompt();
    await expect(pending).resolves.toBe(false);
  });

  it('abandoning after an answer changes nothing: the acknowledged result stands', async () => {
    const pending = requestBackupAcknowledgement({ walletName: 'UniSat', address: ADDRESS });
    answerBackupPrompt(true);
    abandonBackupPrompt();
    await expect(pending).resolves.toBe(true);
  });
});

describe('overlapping connection attempts', () => {
  it('returns silently, without a cancellation message, while another attempt is in progress', async () => {
    const { setWalletConnectionPending } = await import('../src/wallet/wallet-connection-state');
    const { connectWallet } = await import('../src/wallet/connect-wallet');
    setWalletConnectionPending(true);
    try {
      const result = await connectWallet({
        isDev: false, isDemoBuild: false, connectRegtest: () => Promise.reject(new Error('not used')),
      });
      expect(result).toEqual({ ok: false, messageKey: '' });
    } finally {
      setWalletConnectionPending(false);
    }
  });
});
