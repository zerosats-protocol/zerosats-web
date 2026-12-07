import { expect, it, vi } from 'vitest';
import { NETWORK_MINT_PARAMETERS } from 'zerosats-validator/consensus/params';

const mocks = vi.hoisted(() => ({
  deriveBuyKey: vi.fn(),
}));

vi.mock('../src/wallet/key-derivation', () => ({ getActiveDerivedWallet: () => ({
  seed: 'fixture-seed', ownerPk: '1', viewPk: NETWORK_MINT_PARAMETERS.regtest.noReferrerRewardViewPkHex,
}) }));
vi.mock('../src/api/node-wallet-balance', () => ({ readNodeWalletCursor: async () => ({
  nextMintKeyIndex: 0,
  notes: [{ commitment: 'buy-note', ownerPk: '7', buyerKeyIndex: '6325168098907922289', spent: true }],
}) }));
vi.mock('../src/api/node-data-source', () => ({ getNodeClient: async () => ({
  statusViewRaw: async () => ({ height: 42, referrers: { '7': { eligible: true } } }),
}) }));
vi.mock('../src/wallet/wallet-status-view', () => ({ walletStatusView: (raw: unknown) => raw }));
vi.mock('../src/wallet/wallet-browser-loader', () => ({ loadWalletBrowser: async () => ({ MINT_KEY_SCAN_GAP_LIMIT: 20 }) }));
vi.mock('../src/wallet/settlement-browser-loader', () => ({
  loadDeriveMintOneTimeKeyFromSeed: async () => async () => { throw new Error('unexpected MINT derivation'); },
  loadDeriveBuyerOneTimeKeyFromSeed: async () => mocks.deriveBuyKey,
}));

import { loadOwnReferralCode } from '../src/referral/load-own-referral-code';

it('loads a BUY-only wallet referral identity from cursor notes', async () => {
  mocks.deriveBuyKey.mockResolvedValue({ buyerPk: '7' });
  const selected = await loadOwnReferralCode('regtest');
  expect(selected?.ownerPk).toBe('7');
  expect(selected?.keyIndex).toBe('6325168098907922289');
  expect(selected?.identities).toEqual([expect.objectContaining({
    ownerPk: '7', keyIndex: '6325168098907922289', keySource: 'buy', payoutScriptHex: null,
  })]);
  expect(selected?.statusHeight).toBe(42);
});
