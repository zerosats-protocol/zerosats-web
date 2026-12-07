import { expect, it, vi } from 'vitest';
import { NETWORK_MINT_PARAMETERS } from 'zerosats-validator/consensus/params';

// Which of several eligible keys is shown as the wallet's main referral code (review of the unreviewed commits, F6).
const payoutScriptHex = `5120${'11'.repeat(32)}`;
const mocks = vi.hoisted(() => ({ referrers: {} as Record<string, unknown> }));

vi.mock('../src/wallet/key-derivation', () => ({ getActiveDerivedWallet: () => ({
  seed: 'fixture-seed', ownerPk: '1', viewPk: NETWORK_MINT_PARAMETERS.regtest.noReferrerRewardViewPkHex,
}) }));
vi.mock('../src/api/node-wallet-balance', () => ({ readNodeWalletCursor: async () => ({
  nextMintKeyIndex: 1,
  notes: [{ commitment: 'buy-note', ownerPk: '7', buyerKeyIndex: '6325168098907922289', spent: true }],
}) }));
vi.mock('../src/api/node-data-source', () => ({ getNodeClient: async () => ({
  statusViewRaw: async () => ({ height: 42, referrers: mocks.referrers }),
}) }));
vi.mock('../src/wallet/wallet-status-view', () => ({ walletStatusView: (raw: unknown) => raw }));
vi.mock('../src/wallet/wallet-browser-loader', () => ({ loadWalletBrowser: async () => ({ MINT_KEY_SCAN_GAP_LIMIT: 20 }) }));
vi.mock('../src/wallet/settlement-browser-loader', () => ({
  loadDeriveMintOneTimeKeyFromSeed: async () => async () => ({ buyerPk: '5' }),
  loadDeriveBuyerOneTimeKeyFromSeed: async () => async () => ({ buyerPk: '7' }),
}));

import { loadOwnReferralCode } from '../src/referral/load-own-referral-code';

it('keeps the registered BUY key as the main code after a MINT key becomes eligible', async () => {
  mocks.referrers = { '5': { eligible: true }, '7': { eligible: true, payoutScriptHex, registrationHeight: 40 } };
  const selected = await loadOwnReferralCode('regtest');
  expect(selected?.ownerPk).toBe('7');
  expect(selected?.payoutScriptHex).toBe(payoutScriptHex);
  expect(selected?.registrationHeight).toBe(40);
  // Both codes are still listed, the main one first.
  expect(selected?.identities.map((identity) => identity.ownerPk)).toEqual(['7', '5']);
});

it('shows the first eligible key when none has a payout address yet', async () => {
  mocks.referrers = { '5': { eligible: true }, '7': { eligible: true } };
  const selected = await loadOwnReferralCode('regtest');
  expect(selected?.ownerPk).toBe('5');
  expect(selected?.payoutScriptHex).toBeNull();
});
