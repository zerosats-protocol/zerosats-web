import { describe, expect, it, vi } from 'vitest';
import { refundOwnerPk, testKeyWallet } from './helpers/test-key-wallet';

// Holds the 20th Poseidon step of one wallet (by its view key), its last refund identity, until released.
const hold = vi.hoisted(() => ({ viewPk: '', calls: 0, released: Promise.resolve() }));
vi.mock('../src/wallet/settlement-browser-loader', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/wallet/settlement-browser-loader')>();
  return { ...original, loadDeriveSpendKeyIdentity: async () => {
    const derive = await original.loadDeriveSpendKeyIdentity();
    return async (params: Parameters<typeof derive>[0]) => {
      if (params.viewPk === hold.viewPk && ++hold.calls === 20) await hold.released;
      return derive(params);
    };
  } };
});

const { refundIdentities } = await import('../src/wallet/refund-identities');

describe('refund identity public keys of several wallets in one browser', () => {
  // CTO review 2026-11-28: wallet A's scan is still deriving when the page switches to wallet B and B scans.
  it('keeps the key wallet A was deriving out of the table of wallet B', async () => {
    const walletA = await testKeyWallet(101);
    const walletB = await testKeyWallet(102);
    let release = () => undefined as void;
    hold.viewPk = walletA.viewPk;
    hold.released = new Promise((resolve) => {
      release = () => resolve();
    });
    const scanA = refundIdentities(walletA, []);
    await vi.waitFor(() => expect(hold.calls).toBe(20));
    const scanB = await refundIdentities(walletB, []);
    release();
    await scanA;
    const againB = await refundIdentities(walletB, []);
    expect(againB.map((entry) => entry.ownerPk)).toEqual(scanB.map((entry) => entry.ownerPk));
    expect(againB[19].ownerPk).toBe(await refundOwnerPk(walletB, 20));
    expect(againB[19].ownerPk).not.toBe(await refundOwnerPk(walletA, 20));
  });
});
