import { describe, expect, it, vi } from 'vitest';
import { attachBuySpendKeyIndexes } from '../src/wallet/buy-note-spend-index';
import type { ScannedNote } from '../src/wallet/scan-cursor';
import { deriveBuyerOneTimeKeyFromSeed } from 'zerosats-validator/market-settlement-browser';
import { resolveSelectedInputs } from '../src/wallet/node-transaction-shared';

// The unspent proof has its own tests (unspent-nullifiers, unspent-proof-spent-notes-only); here it holds.
vi.mock('../src/wallet/unspent-nullifiers', () => ({ requireUnspentNotes: async () => undefined }));

// The validator's scan reports the key index of a BUY note it recognized (review of the unreviewed commits, F4).
const keyIndex = '15468852378378165344';
const note = {
  commitment: '123', ownerPk: '456', txid: 'ab'.repeat(32), kind: 'BUY', spent: false, buyerKeyIndex: keyIndex,
} as ScannedNote;

describe('BUY note spend key index', () => {
  it('keeps the key index the scan reported for a recognized BUY note', () => {
    expect(attachBuySpendKeyIndexes([note])[0].spendKeyIndex).toBe(keyIndex);
  });

  it('derives the spend secret needed to list a confirmed BUY note', async () => {
    const seed = '11'.repeat(32);
    const buyerKey = await deriveBuyerOneTimeKeyFromSeed({ seedHex: seed, keyIndex });
    const [scanned] = attachBuySpendKeyIndexes([{ ...note, ownerPk: buyerKey.buyerPk }]);
    const [selected] = await resolveSelectedInputs([scanned], [scanned], {
      seed, ownerPk: 'different-wallet-owner', spendSecret: 'identity-secret',
    } as Parameters<typeof resolveSelectedInputs>[2]);
    expect(selected.spendSecret).toBe(buyerKey.buyerSpendSecret);
  });

  it('leaves a BUY note without a reported index alone (owned by the wallet identity key)', () => {
    const identityNote = { ...note, buyerKeyIndex: undefined };
    expect(attachBuySpendKeyIndexes([identityNote])[0]).toBe(identityNote);
  });

  it('ignores a malformed index and notes of another kind', () => {
    const notes = [{ ...note, buyerKeyIndex: '01' }, { ...note, buyerKeyIndex: 7 as unknown as string },
      { ...note, kind: 'TRANSFER' }];
    expect(attachBuySpendKeyIndexes(notes).map((entry) => entry.spendKeyIndex))
      .toEqual([undefined, undefined, undefined]);
  });
});
