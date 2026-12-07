import { describe, it } from 'vitest';
import { checkRealMintDrafts } from './helpers/real-mint-check';

describe('a regtest MINT built by the real buildMint', () => {
  it('passes the payee check for the confirmation the mint page shows, and fails when a payment moves', async () => {
    await checkRealMintDrafts('regtest');
  }, 60_000);
});
