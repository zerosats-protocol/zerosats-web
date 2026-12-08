import { createPrivateKey, createPublicKey } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { committedBlock } from './helpers/committed-scan-blocks';
import type { NotesScanView } from '../src/api/node-client';
import { validateNotes } from '../src/api/node-scan-validation';
import { advanceScanCursor } from '../src/wallet/node-wallet-scan';
import { ownListings } from '../src/wallet/own-listings';
import { refundIdentities } from '../src/wallet/refund-identities';
import { emptyScanCursor } from '../src/wallet/scan-cursor';
import { deriveWalletHistory } from '../src/wallet/wallet-history';

// Twentieth review, item 3: the validator's scanner seeds its listing cache from any REFUND record, whoever listed.
// The wallet keeps only its own listings, so another wallet's refunded listing is neither in its cursor nor its history.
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

async function refundBlock(listings: Array<{ listingTxid: string; sellerRefundPk: string }>) {
  const leaves = listings.map((_, index) => String(77 + index));
  return committedBlock({ height: 0, hash: 'aa'.repeat(32), leaves, extra: {
    newCommitments: listings.map(({ listingTxid, sellerRefundPk }, index) => ({
      leafIndex: index, commitment: leaves[index], txid: `e${index + 1}`.repeat(32), type: 'REFUND', sourceData: {
        listingTxid, lotIndex: 0, sellerRefundPk, sellerRefundViewPkHex: 'ab'.repeat(32),
        sellerRecognitionCiphertextHex: 'cd'.repeat(40), shareTableAtomic: ['100000000', '200000000'] } })),
    refunds: listings.map(({ listingTxid }, index) => ({ listingTxid, lotIndex: 0,
      spendingTxid: `e${index + 1}`.repeat(32), commitment: leaves[index] })),
  } });
}

describe('the listings a scan keeps', () => {
  it('leave out another wallet\'s refunded listing and keep this wallet\'s own', async () => {
    const wallet = await testWallet('55'.repeat(32));
    const [ownRefund] = await refundIdentities({ seed: wallet.seedHex, ownerPk: wallet.ownerPk, viewPk: wallet.viewPk },
      []);
    const foreign = 'd1'.repeat(32);
    const own = 'd2'.repeat(32);
    const block = await refundBlock([{ listingTxid: foreign, sellerRefundPk: '123' },
      { listingTxid: own, sellerRefundPk: ownRefund.ownerPk }]);
    const source = { notesScan: async (fromHeight: number) => validateNotes({
      height: 0, fromHeight, nextHeight: null, blocks: [block] }) as unknown as NotesScanView };
    const cursor = await advanceScanCursor({ cursor: emptyScanCursor(), wallet, network: 'regtest', source });
    expect(cursor.listings.map((listing) => listing.listingTxid)).toEqual([own]);
    const listRows = deriveWalletHistory(cursor as never).filter((entry) => entry.kind === 'list');
    expect(listRows.map((entry) => entry.txid)).toEqual([own]);
  });

  it('keep a listing recognized by a view key or refunded to a key that owns one of the wallet\'s notes', () => {
    const listings = [
      { listingTxid: 'a', sellerRefundPk: '1', viewKeyIndex: 3 },
      { listingTxid: 'b', sellerRefundPk: '2' },
      { listingTxid: 'c', sellerRefundPk: '9' },
      { listingTxid: 'd' },
      { listingTxid: 'e', sellerRefundPk: '5' },
    ];
    expect(ownListings(listings, ['5'], [{ ownerPk: '2' }, {}]).map((listing) => listing.listingTxid))
      .toEqual(['a', 'b', 'e']);
  });
});
