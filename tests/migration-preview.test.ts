import { describe, expect, it } from 'vitest';
import {
  connectAndDeriveWallet,
  deriveWalletCandidate,
  createMigrationPlan,
  getActiveDerivedWallet,
} from '../src/wallet/key-derivation';
import vector from './fixtures/wallet-key-derivation.json';
import { auditPassphrase } from './fixtures/audit-web-wallet';

const input = {
  origin: 'http://localhost:5173',
  network: 'regtest' as const,
  signMessage: () => Buffer.from(vector.signatureHex, 'hex').toString('base64'),
};

describe('migration preview identity', () => {
  it('derives a candidate without replacing the connected identity, even if planning fails', async () => {
    await connectAndDeriveWallet(input);
    const connected = getActiveDerivedWallet();
    const candidate = await deriveWalletCandidate({ ...input, passphrase: auditPassphrase });
    expect('result' in candidate).toBe(true);
    if (!('result' in candidate)) throw new Error('candidate derivation failed');
    expect(candidate.result.ownerPk === connected?.ownerPk).toBe(false);
    expect(getActiveDerivedWallet() === connected).toBe(true);
    const plan = createMigrationPlan(connected, candidate.result, { zsatNoteCount: 1 }, 1);
    expect(plan.transactionCount).toBe(1);
    expect(String(plan.estimatedFeeSats)).toBe('601');
    expect(getActiveDerivedWallet() === connected).toBe(true);
    const unavailableNotes = {
      get zsatNoteCount(): number { throw new Error('fixture notes unavailable'); },
    };
    expect(() => createMigrationPlan(connected, candidate.result, unavailableNotes, 1))
      .toThrow('fixture notes unavailable');
    expect(getActiveDerivedWallet() === connected).toBe(true);
  }, 30_000);

  it('preserves the connected identity when candidate signing fails', async () => {
    await connectAndDeriveWallet(input);
    const connected = getActiveDerivedWallet();
    const candidate = await deriveWalletCandidate({
      ...input,
      signMessage: () => { throw new Error('fixture signing failure'); },
    });
    expect(candidate).toMatchObject({ errorCode: 'WALLET_SIGNATURE_FAILED' });
    expect(getActiveDerivedWallet() === connected).toBe(true);
  });
});
