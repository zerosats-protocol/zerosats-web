import { describe, it, vi } from 'vitest';
import { checkRealMintDrafts } from './helpers/real-mint-check';

vi.mock('../src/node/network', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/node/network')>(), ACTIVE_NETWORK: 'signet',
}));

describe('a signet MINT built by the real buildMint', () => {
  it('passes the payee check for the confirmation the mint page shows, and fails when a payment moves', async () => {
    await checkRealMintDrafts('signet');
  }, 60_000);
});
