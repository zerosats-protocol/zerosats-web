import { describe, expect, it } from 'vitest';
import { emptyScanCursor, knownListingsOf, readCursor, writeCursor } from '../src/wallet/scan-cursor';

describe('known listing cursor validation', () => {
  it('drops old entries without a valid listing transaction id when reading', () => {
    const cursor = emptyScanCursor();
    const listingTxid = 'ab'.repeat(32);
    cursor.listings = [{ sellerRefundPk: 'old' }, { listingTxid: 'not-a-txid' }, { listingTxid }];
    writeCursor('listing-validation-test', cursor);

    expect(readCursor('listing-validation-test').listings).toEqual([{ listingTxid }]);
    expect(knownListingsOf(cursor)).toEqual([{ listingTxid }]);
  });
});
