import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveRefundSpendSecretFromSeed } from 'zerosats-validator/market-key-derivation-browser';
import { refundOwnerPk, testKeyWallet } from './helpers/test-key-wallet';

const used = vi.hoisted(() => ({ indexes: [] as number[] }));
vi.mock('../src/wallet/view-key-indexes', () => ({ getUsedViewKeyIndexes: async () => used.indexes }));
vi.mock('../src/wallet/voucher-spend-keys', () => ({ deriveVoucherSpendKeys: async () => [] }));
// Counts the Poseidon derivations of refund identities and the BUY key derivations the lookups make.
const counts = vi.hoisted(() => ({ refundOwnerPks: 0, buyerKeys: 0 }));
vi.mock('../src/wallet/settlement-browser-loader', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/wallet/settlement-browser-loader')>();
  return { ...original,
    loadDeriveSpendKeyIdentity: async () => {
      const derive = await original.loadDeriveSpendKeyIdentity();
      return async (params: Parameters<typeof derive>[0]) => {
        counts.refundOwnerPks += 1;
        return derive(params);
      };
    },
    loadDeriveBuyerOneTimeKeyFromSeed: async () => {
      const derive = await original.loadDeriveBuyerOneTimeKeyFromSeed();
      return async (params: Parameters<typeof derive>[0]) => {
        counts.buyerKeys += 1;
        return derive(params);
      };
    },
  };
});

const { createSpendKeyLookup, spendSecretFor } = await import('../src/wallet/note-spend-keys');

describe('spend keys of refund and UNSTAKE release notes', () => {
  // A new wallet per test: the lookup remembers what it resolved for a wallet.
  let fill = 60;
  beforeEach(() => {
    used.indexes = [];
    fill += 1;
  });

  it('finds a CANCEL refund by its view key index and derives the same secret as the validator', async () => {
    const wallet = await testKeyWallet(fill);
    const note = { commitment: '1', spent: false as const, refund: true, viewKeyIndex: 3,
      ownerPk: await refundOwnerPk(wallet, 3) };
    const ref = await createSpendKeyLookup(wallet, [note]).find(note);
    expect(ref).toEqual({ kind: 'refund', keyIndex: 3 });
    const expected = await deriveRefundSpendSecretFromSeed({ seedHex: wallet.seed, keyIndex: 3 });
    expect(await spendSecretFor(ref!, wallet)).toBe(expected.refundSpendSecret);
    expect(JSON.stringify(ref)).not.toContain(expected.refundSpendSecret);
  });

  it('finds an UNSTAKE release (no view key index) up to index 20 (MAX_REFUND_KEY_SCAN_RANGE), not 21', async () => {
    const wallet = await testKeyWallet(fill);
    const at20 = { commitment: '2', spent: false as const, kind: 'UNSTAKE',
      ownerPk: await refundOwnerPk(wallet, 20) };
    const at21 = { ...at20, commitment: '3', ownerPk: await refundOwnerPk(wallet, 21) };
    const lookup = createSpendKeyLookup(wallet, [at20, at21]);
    expect(await lookup.find(at20)).toEqual({ kind: 'refund', keyIndex: 20 });
    expect(await lookup.find(at21)).toBeNull();
  });

  it('extends the range past the highest index this browser recorded as used', async () => {
    const wallet = await testKeyWallet(fill);
    used.indexes = [2, 4];
    const at24 = { commitment: '4', spent: false as const, kind: 'UNSTAKE',
      ownerPk: await refundOwnerPk(wallet, 24) };
    const at25 = { ...at24, commitment: '5', ownerPk: await refundOwnerPk(wallet, 25) };
    expect(await createSpendKeyLookup(wallet, [at24, at25]).find(at24)).toEqual({ kind: 'refund', keyIndex: 24 });
    expect(await createSpendKeyLookup(wallet, [at24, at25]).find(at25)).toBeNull();
    used.indexes = [2, 5];
    expect(await createSpendKeyLookup(wallet, [at25]).find(at25)).toEqual({ kind: 'refund', keyIndex: 25 });
  });

  // M1 (Fable review 2026-11-28): a CLAIM record's fields pass through to the scanned note, so a node can attach any
  // viewKeyIndex. The range follows the recorded indexes only: this one widens nothing and is looked up at once.
  it('ignores a view key index a scanned note carries, even the largest one', async () => {
    const wallet = await testKeyWallet(fill);
    const at21 = { commitment: '6', spent: false as const, ownerPk: await refundOwnerPk(wallet, 21) };
    const planted = { commitment: '7', spent: false as const, viewKeyIndex: 0xffffffff, ownerPk: wallet.ownerPk };
    const refundLike = { ...at21, commitment: '8', refund: true, viewKeyIndex: 0xffffffff };
    const lookup = createSpendKeyLookup(wallet, [planted, at21, refundLike]);
    expect(await lookup.find(at21)).toBeNull();
    expect(await lookup.find(refundLike)).toBeNull();
  });

  it('answers the identity without a lookup and null for an owner none of the keys derive', async () => {
    const wallet = await testKeyWallet(fill);
    const lookup = createSpendKeyLookup(wallet, []);
    expect(await lookup.find({ commitment: '7', spent: false, ownerPk: wallet.ownerPk })).toEqual({ kind: 'identity' });
    expect(await lookup.find({ commitment: '8', spent: false, ownerPk: '12345' })).toBeNull();
    expect(await lookup.find({ commitment: '9', spent: false })).toBeNull();
  });

  // L4 (Fable review 2026-11-28): an owner no key derives is not looked up again within one lookup, and a later
  // lookup (the next scan) derives no refund identity again.
  it('looks an unknown owner up once per lookup and derives each refund identity once per wallet', async () => {
    const wallet = await testKeyWallet(fill);
    const unknown = { commitment: '9', spent: false as const, ownerPk: '12345', spendKeyIndex: '7' };
    counts.refundOwnerPks = 0;
    counts.buyerKeys = 0;
    const lookup = createSpendKeyLookup(wallet, [unknown]);
    expect(await lookup.find(unknown)).toBeNull();
    expect(await lookup.find({ ...unknown, commitment: '10' })).toBeNull();
    expect(counts.buyerKeys).toBe(1);
    expect(counts.refundOwnerPks).toBe(20);
    expect(await createSpendKeyLookup(wallet, [unknown]).find(unknown)).toBeNull();
    expect(counts.buyerKeys).toBe(2);
    expect(counts.refundOwnerPks).toBe(20);
  });

  // CTO review 2026-11-28: the lookup also depends on the note's spendKeyIndex, so a miss is kept by owner and index.
  it('still finds a note of an owner after a note of that owner with another key index was not found', async () => {
    const wallet = await testKeyWallet(fill);
    const { deriveBuyerOneTimeKeyFromSeed } = await import('zerosats-validator/market-settlement-browser');
    const buyerPk = String((await deriveBuyerOneTimeKeyFromSeed({ seedHex: wallet.seed, keyIndex: '7' })).buyerPk);
    const lookup = createSpendKeyLookup(wallet, []);
    expect(await lookup.find({ commitment: '11', spent: false, ownerPk: buyerPk, spendKeyIndex: '8' })).toBeNull();
    expect(await lookup.find({ commitment: '12', spent: false, ownerPk: buyerPk, spendKeyIndex: '7' }))
      .toEqual({ kind: 'buyer', keyIndex: '7' });
  });
});
