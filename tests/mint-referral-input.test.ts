import { createPrivateKey, createPublicKey } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeReferralCode } from 'zerosats-validator/consensus/browser';

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  nodes: vi.fn(),
  urls: ['http://node-1.test', 'http://node-2.test'] as string[],
}));
vi.mock('../src/build-mode', () => ({ DATA_SOURCE: 'nodes', IS_DEMO_BUILD: false, NODE_URLS: mocks.urls }));
vi.mock('../src/api/node-data-source', () => ({ getAgreeingNodesForWallet: mocks.nodes }));
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: async () => ({ readAgreedMintReferral: mocks.read }),
}));

const { mintReferralInput } = await import('../src/wallet/mint-referral-btc');
const payerHex = '5120' + '33'.repeat(32);
const payer = () => payerHex;
// A real X25519 public key: a referral code carries the referrer's view key.
const viewPk = Buffer.from(String(createPublicKey(createPrivateKey({
  key: Buffer.from(`302e020100300506032b656e04220420${'44'.repeat(32)}`, 'hex'), format: 'der', type: 'pkcs8',
})).export({ format: 'jwk' }).x), 'base64url').toString('hex');
const code = encodeReferralCode({ network: 'regtest', ownerPk: '12345', viewPk });

beforeEach(() => {
  mocks.read.mockReset().mockResolvedValue({ facts: '{}', agreedNodes: 2, tradeable: true });
  mocks.nodes.mockReset().mockResolvedValue({ writesPaused: false, nodes: [
    { url: 'http://node-1.test', height: 9 }, { url: 'http://node-2.test', height: 9 }] });
});

// What nodeMint passes buildMint about the referral, by the mode the agreed status view reports.
describe('the referral input of a MINT', () => {
  it('is nothing under the original rule, whose nodes may not report a mode', async () => {
    for (const mint of [{}, { referralMode: 'zsat-note-v1' }]) {
      await expect(mintReferralInput({ kind: 'mint', outputs: [], networkFeeSats: 1n, burnSats: 0n,
        mintReferralCode: code }, { mint }, payer, 'regtest'))
        .resolves.toMatchObject({ btc: false, requestedReferrerPk: '12345', options: {} });
    }
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('is the facts two agreeing nodes confirm under btc-10pct, for the carrier script and the code entered', async () => {
    const input = await mintReferralInput({ kind: 'mint', outputs: [], networkFeeSats: 1n, burnSats: 0n,
      mintReferralCode: code }, { mint: { referralMode: 'btc-10pct' } }, payer, 'regtest');
    expect(input).toMatchObject({ btc: true, requestedReferrerPk: '12345',
      options: { confirmedMintReferral: { agreedNodes: 2 } } });
    expect(mocks.read.mock.calls[0][0]).toMatchObject({ payerScriptHex: payerHex, referrerPk: '12345',
      endpoints: [{ apiUrl: 'http://node-1.test' }, { apiUrl: 'http://node-2.test' }] });
  });

  // The confirmation was signed on these facts; the wallet's window may have been open for long.
  it('is read again once the wallet signed, and refused when the facts changed or no longer agree', async () => {
    const input = () => mintReferralInput({ kind: 'mint', outputs: [], networkFeeSats: 1n, burnSats: 0n,
      mintReferralCode: code }, { mint: { referralMode: 'btc-10pct' } }, payer, 'regtest');
    const unchanged = await input();
    await expect(unchanged.requireUnchanged()).resolves.toBeUndefined();
    expect(mocks.read).toHaveBeenCalledTimes(2);
    const changed = await input();
    mocks.read.mockResolvedValue({ facts: '{"payout":"another"}', agreedNodes: 2, tradeable: true });
    await expect(changed.requireUnchanged()).rejects.toMatchObject({ code: 'MINT_REFERRAL_CHANGED_AFTER_SIGNING' });
  });

  it('is only the choice, without a read, when the user mints without a referral', async () => {
    const input = await mintReferralInput({ kind: 'mint', outputs: [], networkFeeSats: 1n, burnSats: 0n,
      mintReferralCode: code, mintWithoutReferral: true }, { mint: { referralMode: 'btc-10pct' } }, payer, 'regtest');
    expect(input).toMatchObject({ btc: true, requestedReferrerPk: null, options: { withoutReferral: true } });
    await input.requireUnchanged();
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('is refused when a node reports a rule this network does not run, or the nodes disagree', async () => {
    await expect(mintReferralInput({ kind: 'mint', outputs: [], networkFeeSats: 1n, burnSats: 0n },
      { mint: { referralMode: 'btc-10pct' } }, payer, 'signet')).rejects.toMatchObject({
      code: 'MINT_REFERRAL_MODE_MISMATCH' });
    mocks.nodes.mockResolvedValue({ writesPaused: true, nodes: [] });
    await expect(mintReferralInput({ kind: 'mint', outputs: [], networkFeeSats: 1n, burnSats: 0n },
      { mint: { referralMode: 'btc-10pct' } }, payer, 'regtest')).rejects.toMatchObject({
      code: 'NODE_DISAGREEMENT' });
  });
});
