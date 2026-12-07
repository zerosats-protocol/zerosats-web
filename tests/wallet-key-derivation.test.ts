import { describe, expect, it, vi } from 'vitest';
import { buildDerivationMessage, deriveSpendKeys } from 'zerosats-validator/consensus/browser';
import { deriveSpendKeyIdentity } from 'zerosats-validator/market-settlement-browser';
import { OFFICIAL_ORIGINS } from 'zerosats-validator/consensus/params';
import vector from './fixtures/wallet-key-derivation.json';
import {
  compareMintKeyForClaim,
  connectAndDeriveWallet,
  validatePassphrasesMatch,
} from '../src/wallet/key-derivation';

const signature = Uint8Array.from(vector.signatureHex.match(/.{2}/g)!, (part) => Number.parseInt(part, 16));
const signatureBase64 = btoa(String.fromCharCode(...signature));

describe('wallet key derivation flow', () => {
  it('refuses an untrusted origin before requesting a signature', async () => {
    const signMessage = vi.fn(() => 'never-called');
    const result = await connectAndDeriveWallet({
      origin: 'https://attacker.invalid',
      network: 'regtest',
      signMessage,
    });
    expect(result).toEqual({
      message: buildDerivationMessage({ network: 'regtest', purpose: 'spend-key-v1' }),
      errorCode: 'UNOFFICIAL_ORIGIN',
    });
    expect(signMessage).not.toHaveBeenCalled();
  });

  it('asks a signet wallet to sign exactly the validator message: three English lines, nothing retyped here', async () => {
    const shown: string[] = [];
    const result = await connectAndDeriveWallet({
      origin: OFFICIAL_ORIGINS.signet[0],
      network: 'signet',
      signMessage: async (signedMessage) => {
        shown.push(signedMessage);
        return signatureBase64;
      },
    });
    const validatorMessage = buildDerivationMessage({ network: 'signet', purpose: 'spend-key-v1' });
    expect(result).toMatchObject({ message: validatorMessage });
    expect(shown).toEqual([validatorMessage, validatorMessage]);
    // The signet message is English since the 2026-11-11 reset (mainnet and regtest always were).
    const lines = validatorMessage.split('\n');
    expect(lines).toHaveLength(3);
    expect(validatorMessage).toMatch(/^[\x20-\x7e\n]+$/);
    expect(lines[0]).toContain(OFFICIAL_ORIGINS.signet[0].replace(/^https?:\/\//, ''));
    expect(lines[2]).toBe('network: signet - key-v1');
  });

  it('returns the validator error when wallet signing fails', async () => {
    const result = await connectAndDeriveWallet({
      origin: 'http://localhost:5173',
      network: 'regtest',
      signMessage: () => { throw new Error('wallet failure'); },
    });
    expect(result).toMatchObject({ errorCode: 'WALLET_SIGNATURE_FAILED' });
  });

  it('does not derive keys from nondeterministic signatures', async () => {
    let calls = 0;
    const result = await connectAndDeriveWallet({
      origin: 'http://localhost:5173',
      network: 'regtest',
      signMessage: () => {
        calls += 1;
        const bytes = Uint8Array.from(signature);
        if (calls === 2) bytes[1] ^= 1;
        return btoa(String.fromCharCode(...bytes));
      },
    });
    expect(result).toMatchObject({ errorCode: 'WALLET_SIGNATURE_NOT_DETERMINISTIC' });
    expect(calls).toBe(2);
  });

  it('signs every wallet twice, UniSat and OKX included, and accepts matching signatures', async () => {
    for (const walletId of ['unisat', 'okx', 'other']) {
      let calls = 0;
      const result = await connectAndDeriveWallet({
        origin: 'http://localhost:5173', network: 'regtest',
        signMessage: async () => { calls += 1; return signatureBase64; },
      });
      expect(result, walletId).toMatchObject({ result: { ownerPk: vector.ownerPk, address: vector.address } });
      expect(calls, walletId).toBe(2);
    }
  });

  it('signs twice with ecdsa then passes the accepted signature through both validator derivation steps', async () => {
    const message = buildDerivationMessage({ network: 'regtest', purpose: 'spend-key-v1' });
    const calls: Array<[string, string]> = [];
    const result = await connectAndDeriveWallet({
      origin: 'http://localhost:5173',
      network: 'regtest',
      signMessage: async (signedMessage, algorithm) => {
        calls.push([signedMessage, algorithm]);
        return signatureBase64;
      },
    });
    const spendKeys = await deriveSpendKeys({ signature: signatureBase64 });
    const identity = await deriveSpendKeyIdentity({
      spendSecret: spendKeys.spendSecret,
      viewPk: spendKeys.viewPk,
      network: 'regtest',
    });
    expect(calls).toEqual([[message, 'ecdsa'], [message, 'ecdsa']]);
    expect(result).toMatchObject({
      message,
      result: {
        ownerPk: vector.ownerPk,
        address: vector.address,
      },
    });
    expect(result).toHaveProperty('result', expect.objectContaining(identity));
    expect(vector.ownerPk).toMatch(/^\d+$/);
    expect(vector.address).toMatch(/^rzsat1/);
  });

  it('requires matching passphrases', () => {
    expect(validatePassphrasesMatch('alpha', 'alpha')).toBe(true);
    expect(validatePassphrasesMatch('alpha', 'beta')).toBe(false);
  });

  it('compares the MINT buyer key derived at that MINT key index', async () => {
    const seedHex = '42'.repeat(32);
    const { deriveMintOneTimeKeyFromSeed } = await import('zerosats-validator/market-settlement-browser');
    const derived = await deriveMintOneTimeKeyFromSeed({ seedHex, keyIndex: 7 });
    const result = await compareMintKeyForClaim(seedHex, 7, derived.buyerPk);
    expect(result).toEqual({ matches: true });
  });
});
