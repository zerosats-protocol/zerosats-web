import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  getValidatedRecipientAddress,
  validateRecipientAddress,
  type RecipientAddressResult,
} from '../src/wallet/recipient-address';

interface AddressVector {
  network: 'mainnet' | 'signet' | 'regtest';
  ownerPk: string;
  viewPkHex: string;
  address: string;
}

const addressVectors = JSON.parse(readFileSync(
  '../zerosats_validator/e2e1/fixtures/encoding-v1/address-vectors.json',
  'utf8',
)) as AddressVector[];

describe('ZSAT receiving addresses', () => {
  it('blocks submission when the current input differs from the validated address', () => {
    const address = addressVectors[0].address;
    const validation: RecipientAddressResult = {
      valid: true,
      address,
      decoded: {
        network: 'mainnet',
        version: 0,
        ownerPk: '1',
        viewPkHex: 'a4e09292b651c278b9772c569f5fa9bb13d906b46ab68c9df9dc2b4409f8a209',
      },
    };

    expect(getValidatedRecipientAddress(validation, `${address.slice(0, -1)}x`)).toBeNull();
    expect(getValidatedRecipientAddress(validation, ` ${address} `)).toBe(address);
  });

  it.each(addressVectors)('decodes the $network golden vector', async (vector) => {
    await expect(validateRecipientAddress(vector.address, vector.network)).resolves.toEqual({
      valid: true,
      address: vector.address,
      decoded: {
        network: vector.network,
        version: 0,
        ownerPk: vector.ownerPk,
        viewPkHex: vector.viewPkHex,
      },
    });
  }, 15_000);

  it('returns verifier error codes for Bitcoin, wrong-network, mixed-case and bad-checksum inputs', async () => {
    const regtestAddress = addressVectors.find((vector) => vector.network === 'regtest')!.address;
    const mainnetAddress = addressVectors.find((vector) => vector.network === 'mainnet')!.address;
    const mixedCaseAddress = `${regtestAddress.slice(0, 4).toUpperCase()}${regtestAddress.slice(4)}`;
    const finalCharacter = regtestAddress.at(-1)!;
    const badChecksumAddress = `${regtestAddress.slice(0, -1)}${finalCharacter === 'q' ? 'p' : 'q'}`;

    await expect(validateRecipientAddress('bcrt1qexample', 'regtest')).resolves.toEqual({
      valid: false,
      error: 'ADDRESS_IS_BITCOIN_ADDRESS',
    });
    await expect(validateRecipientAddress(mainnetAddress, 'regtest')).resolves.toEqual({
      valid: false,
      error: 'ADDRESS_WRONG_NETWORK',
    });
    await expect(validateRecipientAddress(mixedCaseAddress, 'regtest')).resolves.toEqual({
      valid: false,
      error: 'ADDRESS_MIXED_CASE',
    });
    await expect(validateRecipientAddress(badChecksumAddress, 'regtest')).resolves.toEqual({
      valid: false,
      error: 'ADDRESS_BAD_CHECKSUM',
    });
  });

  it('uses the generic invalid-address error for other verifier failures', async () => {
    await expect(validateRecipientAddress('rzsat1invalid', 'regtest')).resolves.toEqual({
      valid: false,
      error: 'ADDRESS_INVALID',
    });
  });
});
