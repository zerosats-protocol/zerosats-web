import { describe, expect, it, vi } from 'vitest';
import { buildDerivationMessage, deriveSpendKeys } from 'zerosats-validator/consensus/browser';
import fixture from './fixtures/wallet-root-signature.json';
import { deriveWalletCandidate, readSigningAccount } from '../src/wallet/key-derivation';

// Public BIP-86 test key; rs and seed come from an independent signer (validator fixtures/wallet-root-signature-v1).
type Network = 'mainnet' | 'rehearsal' | 'signet';
const ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const vectorOf = (network: Network) => fixture.vectors.find((vector) => vector.network === network)!;
const compact = (rsHex: string) => Buffer.from(`20${rsHex}`, 'hex').toString('base64');
const highS = (rs: string) =>
  rs.slice(0, 64) + (ORDER - BigInt(`0x${rs.slice(64)}`)).toString(16).padStart(64, '0');
const accountOf = (network: Network) => ({ address: vectorOf(network).address, publicKeyHex: fixture.publicKeyHex });

vi.mock('../src/node/official-origin', () => ({ isAllowedSigningOrigin: () => true }));

const derive = (network: Network, signature: string, account: { address: string; publicKeyHex: string } | undefined =
  accountOf(network)) => {
  const signMessage = vi.fn(() => signature);
  return deriveWalletCandidate({ origin: 'https://example.invalid', network, signMessage, account })
    .then((outcome) => ({ outcome, asked: signMessage.mock.calls.length }));
};

describe('the key signature comes from the connected account', () => {
  it('gives the reference seed on mainnet and the rehearsal, for the low-S and the high-S signature', async () => {
    for (const network of ['mainnet', 'rehearsal'] as const) {
      const { rs, seed } = vectorOf(network);
      for (const signature of [compact(rs), compact(highS(rs))]) {
        expect((await derive(network, signature)).outcome).toMatchObject({ result: { seed } });
      }
    }
  });

  it('refuses a missing or foreign public key before it asks for a signature, and then a foreign signature', async () => {
    for (const network of ['mainnet', 'rehearsal'] as const) {
      const { address, rs } = vectorOf(network);
      expect(await derive(network, compact(rs), { address, publicKeyHex: '' }))
        .toMatchObject({ asked: 0, outcome: { errorCode: 'WALLET_PUBLIC_KEY_UNAVAILABLE' } });
      expect(await derive(network, compact(rs), { address, publicKeyHex: `02${'79be667ef9dcbbac55a06295ce870b07'
        + '029bfcdb2dce28d959f2815b16f81798'}` }))
        .toMatchObject({ asked: 0, outcome: { errorCode: 'WALLET_PUBLIC_KEY_NOT_FOR_ADDRESS' } });
      expect((await derive(network, compact('42'.repeat(64)))).outcome)
        .toMatchObject({ errorCode: 'WALLET_SIGNATURE_NOT_BY_ACCOUNT' });
    }
  });

  it('keeps the key of every signet wallet, byte for byte, and names the failed check', async () => {
    const { rs, seed } = vectorOf('signet');
    for (const signature of [compact(rs), compact(highS(rs)), compact('42'.repeat(64))]) {
      const { outcome } = await derive('signet', signature);
      const before = await deriveSpendKeys({ signature });
      expect(outcome).toMatchObject({ result: before });
    }
    expect((await derive('signet', compact(rs))).outcome).toMatchObject({ result: { seed } });
    expect((await derive('signet', compact(rs))).outcome).not.toHaveProperty('accountWarning');
    expect((await derive('signet', compact('42'.repeat(64)))).outcome)
      .toHaveProperty('accountWarning', 'WALLET_SIGNATURE_NOT_BY_ACCOUNT');
    expect((await derive('signet', compact(rs), await readSigningAccount({}, 'x'))).outcome)
      .toHaveProperty('accountWarning', 'WALLET_PUBLIC_KEY_UNAVAILABLE');
  });

  it('reads the key from the wallet and treats a wallet that fails to answer as one without a key', async () => {
    expect(await readSigningAccount({ publicKey: async () => '02ab' }, 'a')).toEqual({ address: 'a',
      publicKeyHex: '02ab' });
    expect(await readSigningAccount({ publicKey: async () => { throw new Error('no'); } }, 'a'))
      .toEqual({ address: 'a', publicKeyHex: '' });
    expect(buildDerivationMessage({ network: 'signet', purpose: 'spend-key-v1' })).toContain('network: signet');
  });

  it('keeps neither the signature nor the key hashed from it in the wallet object', async () => {
    const { outcome } = await derive('mainnet', compact(vectorOf('mainnet').rs));
    if (!('result' in outcome)) throw new Error('no keys');
    expect(Object.keys(outcome.result).sort())
      .toEqual(['address', 'kdf', 'ownerPk', 'seed', 'spendSecret', 'viewPk', 'viewSecret']);
  });
});
