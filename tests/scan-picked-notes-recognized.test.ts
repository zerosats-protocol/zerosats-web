import { createPrivateKey, createPublicKey } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { committedBlock } from './helpers/committed-scan-blocks';
import type { NotesScanView } from '../src/api/node-client';
import { validateNotes } from '../src/api/node-scan-validation';
import { validator } from '../src/server/regtest-paths';
import { advanceScanCursor } from '../src/wallet/node-wallet-scan';
import { emptyScanCursor } from '../src/wallet/scan-cursor';

// Twentieth review L-2: after the scan checks pick each record by the fields scanAcc covers (N-2), the validator's
// scanner still recognizes this wallet's honest notes. A CLAIM note and a BUY note of a test wallet, their commitments
// worked out with the validator's own functions, go through validateNotes and the real scanner (advanceScanCursor),
// once as an honest node serves them and once with fields a lying node adds.
const core = (file: string) => import(/* @vite-ignore */
  pathToFileURL(join(realpathSync(validator), '..', 'packages/zsat-core/src', file)).href);

async function testWallet(seedHex: string) {
  const derivation = await import('zerosats-validator/market-key-derivation-browser');
  const { deriveSpendKeyIdentity } = await import('zerosats-validator/market-settlement-browser');
  const { spendSecret } = await derivation.deriveWalletIdentitySpendSecret({ seedHex });
  const viewSecretHex = derivation.deriveViewSecretFromSeed({ seedHex, keyIndex: 0 });
  const privateKey = createPrivateKey({
    key: Buffer.from(`302e020100300506032b656e04220420${viewSecretHex}`, 'hex'), format: 'der', type: 'pkcs8',
  });
  const viewPk = Buffer.from(String(createPublicKey(privateKey).export({ format: 'jwk' }).x), 'base64url');
  const { ownerPk } = await deriveSpendKeyIdentity({ spendSecret, viewPk, network: 'regtest' });
  return { seedHex, ownerPk: String(ownerPk), spendSecret: String(spendSecret), viewSecretHex,
    viewPk: viewPk.toString('hex') };
}

async function honestBlock(seedHex: string) {
  const { deriveBuyerOneTimeKeyFromSeed } = await import('zerosats-validator/market-settlement-browser');
  const { computeNoteCommitment } = await core('rules/note-commitment.mjs');
  const { poseidonHash } = await core('rules/note-primitives.mjs');
  const { deriveMarketNote } = await core('rules/market-note.mjs');
  const { BUY_RHO_DOMAIN } = await core('params/consensus.mjs');
  const claimKey = await deriveBuyerOneTimeKeyFromSeed({ seedHex, keyIndex: '7' });
  const claimNote = { assetId: '1', ownerPk: String(claimKey.buyerPk), buyerKeyIndex: '7', rho: '12345',
    valueAtomic: '300000000', credits: '0' };
  const claimCommitment = String(await computeNoteCommitment({ assetId: claimNote.assetId,
    value: claimNote.valueAtomic, credits: claimNote.credits, rho: claimNote.rho }, claimNote.ownerPk,
  async (fields: unknown[]) => poseidonHash(fields)));
  const buyKey = await deriveBuyerOneTimeKeyFromSeed({ seedHex, keyIndex: '9' });
  const buyTxid = 'b1'.repeat(32);
  const listingTxid = 'c1'.repeat(32);
  const buyNote = await deriveMarketNote({ txid: buyTxid, lotIndex: 0, valueAtomic: '500000000',
    ownerPk: buyKey.buyerPk, domain: BUY_RHO_DOMAIN, listingTxid });
  const claimTxid = 'a1'.repeat(32);
  const leaves = [claimCommitment, String(buyNote.commitment)];
  return committedBlock({ height: 0, hash: 'aa'.repeat(32), leaves, extra: {
    newCommitments: [
      { leafIndex: 0, commitment: leaves[0], txid: claimTxid, type: 'CLAIM' },
      { leafIndex: 1, commitment: leaves[1], txid: buyTxid, type: 'BUY', sourceData: { listingTxid, lotIndex: 0,
        buyerPk: String(buyKey.buyerPk), buyerKeyIndex: '9', valueAtomic: '500000000', unitPriceSats: '15' } },
    ],
    claims: [{ txid: claimTxid, entitlementIds: ['e1'], note: { ...claimNote, commitment: claimCommitment } }],
  } });
}

async function scannedNotes(block: Record<string, unknown>, wallet: Awaited<ReturnType<typeof testWallet>>) {
  const source = { notesScan: async (fromHeight: number) => validateNotes({
    height: 0, fromHeight, nextHeight: null, blocks: [block] }) as unknown as NotesScanView };
  const cursor = await advanceScanCursor({ cursor: emptyScanCursor(), wallet, network: 'regtest', source });
  return cursor.notes.map((note) => ({ commitment: note.commitment, kind: note.kind, ownerPk: note.ownerPk,
    spendKeyIndex: note.spendKeyIndex ?? note.buyerKeyIndex, value: note.valueAtomic ?? note.value }));
}

describe('notes the scanner recognizes from the picked records (N-2, twentieth review L-2)', () => {
  it('finds a CLAIM note and a BUY note of the wallet, as served and with fields a node added', async () => {
    const seedHex = '44'.repeat(32);
    const wallet = await testWallet(seedHex);
    const block = await honestBlock(seedHex);
    const honest = await scannedNotes(block, wallet);
    expect(honest.map((note) => note.kind).sort()).toEqual(['BUY', 'CLAIM']);
    expect(honest.find((note) => note.kind === 'CLAIM')).toMatchObject({ spendKeyIndex: '7', value: '300000000' });
    expect(honest.find((note) => note.kind === 'BUY')).toMatchObject({ value: '500000000' });

    const lying = structuredClone(block) as typeof block & { claims: Array<{ note: Record<string, unknown> }>;
      newCommitments: Array<{ sourceData?: Record<string, unknown> }> };
    lying.claims[0].note.spendKeyIndex = '999999';
    lying.newCommitments[1].sourceData!.viewKeyIndex = 4;
    expect(await scannedNotes(lying, wallet)).toEqual(honest);
  });
});
