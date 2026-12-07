import { describe, expect, it } from 'vitest';
import * as walletBrowser from 'zerosats-validator/wallet-browser';
import { MAX_PRESIGN_PSBT_CHARS } from '../src/api/node-listing-presigs-validation';

describe('frontend copies of validator constants', () => {
  it('keeps the presignature length limit equal to the validator export', () => {
    expect(walletBrowser.MAX_PRESIGN_PSBT_CHARS).toBe(4_000);
    expect(MAX_PRESIGN_PSBT_CHARS).toBe(walletBrowser.MAX_PRESIGN_PSBT_CHARS);
  });
});
