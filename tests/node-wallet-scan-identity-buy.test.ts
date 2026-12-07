import { createPrivateKey, createPublicKey } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { committedBlock } from './helpers/committed-scan-blocks';
import type { NotesScanView } from '../src/api/node-client';
import { validateNotes } from '../src/api/node-scan-validation';
import { emptyScanCursor } from '../src/wallet/scan-cursor';

// Validator 7be18c529 recognizes BUY notes that frontends up to 019860b issued to the wallet identity key, but only
// when the scan input carries that identity: ownerPk and its spend secret. This pins the inputs the wallet passes.
const captured = vi.hoisted(() => ({ inputs: [] as Array<Record<string, unknown>> }));
vi.mock('zerosats-validator/market-settlement-browser', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return {
    ...original,
    scanNotesForViewKeys: async (input: Record<string, unknown>) => {
      captured.inputs.push(input);
      return (original.scanNotesForViewKeys as (value: unknown) => Promise<unknown>)(input);
    },
  };
});

import { advanceScanCursor } from '../src/wallet/node-wallet-scan';

describe('identity-key BUY recognition inputs', () => {
  it('passes the wallet seed, identity owner and identity spend secret to the validator scanner', async () => {
    const seedHex = '33'.repeat(32);
    const derivation = await import('zerosats-validator/market-key-derivation-browser');
    const { deriveSpendKeyIdentity } = await import('zerosats-validator/market-settlement-browser');
    const { spendSecret } = await derivation.deriveWalletIdentitySpendSecret({ seedHex });
    const viewSecretHex = derivation.deriveViewSecretFromSeed({ seedHex, keyIndex: 0 });
    const privateKey = createPrivateKey({
      key: Buffer.from(`302e020100300506032b656e04220420${viewSecretHex}`, 'hex'), format: 'der', type: 'pkcs8',
    });
    const viewPk = Buffer.from(String(createPublicKey(privateKey).export({ format: 'jwk' }).x), 'base64url');
    const { ownerPk } = await deriveSpendKeyIdentity({ spendSecret, viewPk, network: 'regtest' });
    const wallet = { seedHex, ownerPk: String(ownerPk), spendSecret: String(spendSecret), viewSecretHex,
      viewPk: viewPk.toString('hex') };
    const blocks = [await committedBlock({ height: 0, hash: 'aa'.repeat(32) })];
    const source = { notesScan: async (fromHeight: number) => validateNotes({
      height: 0, fromHeight, nextHeight: null, blocks: blocks.slice(fromHeight) }) as unknown as NotesScanView };
    await advanceScanCursor({ cursor: emptyScanCursor(), wallet, network: 'regtest', source });
    expect(captured.inputs.length).toBeGreaterThan(0);
    for (const input of captured.inputs) {
      expect(input.seedHex).toBe(wallet.seedHex);
      expect(input.ownerPk).toBe(wallet.ownerPk);
      expect(input.spendKeys).toContainEqual({ ownerPk: wallet.ownerPk, spendSecret: wallet.spendSecret });
      // The identity key plus the first twenty operational view keys; a new wallet has recorded no change index.
      expect((input.viewKeys as Array<{ index: number }>).map((key) => key.index))
        .toEqual(Array.from({ length: 21 }, (_, index) => index));
      expect(input.changeViewKeyIndexes).toEqual([]);
    }
  });
});
