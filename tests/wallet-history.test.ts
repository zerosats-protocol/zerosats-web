import { describe, expect, it } from 'vitest';
import type { NoteScanBlock } from '../src/api/node-client';
import { collectSales } from '../src/wallet/scan-sales';
import type { ScannedNote, ScannedSale } from '../src/wallet/scan-cursor';
import { deriveWalletHistory } from '../src/wallet/wallet-history';

const txid = (byte: string) => byte.repeat(32);
const LISTING = txid('aa');
const OTHER_LISTING = txid('ab');

function note(fields: Partial<ScannedNote> & { commitment: string }): ScannedNote {
  return { spent: false, ...fields };
}

function emptyHistoryCursor() {
  return { notes: [] as ScannedNote[], listings: [] as Record<string, unknown>[], sales: [] as ScannedSale[] };
}

describe('wallet history derivation', () => {
  it('groups CLAIM notes by transaction into one claim row', () => {
    const cursor = emptyHistoryCursor();
    cursor.notes = [
      note({ commitment: '1', kind: 'CLAIM', txid: txid('01'), valueAtomic: '300', height: 5 }),
      note({ commitment: '2', kind: 'CLAIM', txid: txid('01'), valueAtomic: '200', height: 5 }),
    ];
    expect(deriveWalletHistory(cursor)).toEqual([
      { kind: 'claim', txid: txid('01'), height: 5, amountAtomic: 500n, status: 'confirmed' },
    ]);
  });

  it('counts BUY notes of one transaction as lots and reads a unit price only when the notes carry one', () => {
    const cursor = emptyHistoryCursor();
    cursor.notes = [
      note({ commitment: '1', kind: 'BUY', txid: txid('02'), valueAtomic: '1000', height: 7 }),
      note({ commitment: '2', kind: 'BUY', txid: txid('02'), valueAtomic: '1500', height: 7 }),
      note({ commitment: '3', kind: 'BUY', txid: txid('03'), valueAtomic: '400', height: 8, unitPriceSats: 120 }),
    ];
    expect(deriveWalletHistory(cursor)).toEqual([
      { kind: 'buy', txid: txid('03'), height: 8, lotCount: 1, amountAtomic: 400n, unitPriceSats: 120n,
        status: 'confirmed' },
      { kind: 'buy', txid: txid('02'), height: 7, lotCount: 2, amountAtomic: 2500n, status: 'confirmed' },
    ]);
  });

  it('groups sales by BUY transaction with the price and lot sats from the own listing record', () => {
    const cursor = emptyHistoryCursor();
    cursor.listings = [{ listingTxid: LISTING, shareTableAtomic: ['100', '250', '250'], height: 3,
      unitPriceSats: [120, 120, 120], lotGrossPricesSats: [12, 30, 30] }];
    cursor.sales = [
      { listingTxid: LISTING, lotIndex: 1, txid: txid('04'), height: 9, valueAtomic: '250' },
      { listingTxid: LISTING, lotIndex: 2, txid: txid('04'), height: 9, valueAtomic: '240' },
    ];
    expect(deriveWalletHistory(cursor)).toEqual([
      { kind: 'sell', txid: txid('04'), height: 9, lotCount: 2, amountAtomic: 490n, unitPriceSats: 120n, sats: 60n,
        status: 'confirmed' },
      { kind: 'list', txid: LISTING, height: 3, lotCount: 3, amountAtomic: 600n, unitPriceSats: 120n, sats: 72n,
        status: 'confirmed' },
    ]);
  });

  it('leaves the sale price unknown when the listing record has no prices', () => {
    const cursor = emptyHistoryCursor();
    cursor.sales = [{ listingTxid: OTHER_LISTING, lotIndex: 0, txid: txid('05'), height: 4, valueAtomic: '90' }];
    expect(deriveWalletHistory(cursor)).toEqual([
      { kind: 'sell', txid: txid('05'), height: 4, lotCount: 1, amountAtomic: 90n, status: 'confirmed' },
    ]);
  });

  it('groups lot refunds of one CANCEL transaction into one cancel row', () => {
    const cursor = emptyHistoryCursor();
    cursor.notes = [
      note({ commitment: '1', refund: true, txid: txid('06'), listingTxid: LISTING, lotIndex: 0, valueAtomic: '100',
        height: 11 }),
      note({ commitment: '2', refund: true, txid: txid('06'), listingTxid: LISTING, lotIndex: 2, valueAtomic: '250',
        height: 11 }),
    ];
    expect(deriveWalletHistory(cursor)).toEqual([
      { kind: 'cancel', txid: txid('06'), height: 11, lotCount: 2, amountAtomic: 350n, status: 'confirmed' },
    ]);
  });

  it('shows a received TRANSFER and a sent TRANSFER as spent minus change', () => {
    const cursor = emptyHistoryCursor();
    cursor.notes = [
      note({ commitment: '1', commitmentType: 'TRANSFER', txid: txid('07'), valueAtomic: '900', height: 2,
        spent: true, spentHeight: 6 }),
      note({ commitment: '2', kind: 'CLAIM', txid: txid('08'), valueAtomic: '400', height: 1, spent: true,
        spentHeight: 6 }),
      note({ commitment: '3', commitmentType: 'TRANSFER', txid: txid('09'), valueAtomic: '350', height: 6,
        change: true }),
    ];
    expect(deriveWalletHistory(cursor)).toEqual([
      { kind: 'transfer-out', txid: txid('09'), height: 6, amountAtomic: 950n, status: 'confirmed' },
      { kind: 'transfer-in', txid: txid('07'), height: 2, amountAtomic: 900n, status: 'confirmed' },
      { kind: 'claim', txid: txid('08'), height: 1, amountAtomic: 400n, status: 'confirmed' },
    ]);
  });

  it('skips a sent TRANSFER when another own transaction returned change in the same block', () => {
    const cursor = emptyHistoryCursor();
    cursor.notes = [
      note({ commitment: '1', kind: 'CLAIM', txid: txid('0a'), valueAtomic: '1000', height: 1, spent: true,
        spentHeight: 4 }),
      note({ commitment: '2', commitmentType: 'TRANSFER', txid: txid('0b'), valueAtomic: '100', height: 4,
        change: true }),
      note({ commitment: '3', commitmentType: 'LIST', txid: txid('0c'), valueAtomic: '200', height: 4,
        change: true }),
    ];
    expect(deriveWalletHistory(cursor).map((entry) => entry.kind)).toEqual(['claim']);
  });

  it('puts pending entries first, then newest block first, and drops a pending entry once it is confirmed', () => {
    const cursor = emptyHistoryCursor();
    cursor.notes = [
      note({ commitment: '1', kind: 'CLAIM', txid: txid('10'), valueAtomic: '5', height: 3 }),
      note({ commitment: '2', kind: 'BUY', txid: txid('11'), valueAtomic: '6', height: 12 }),
    ];
    cursor.listings = [{ listingTxid: txid('12'), shareTableAtomic: ['7'] }];
    const pending = [
      { kind: 'list' as const, txid: txid('13'), lotCount: 1, amountAtomic: 8n, unitPriceSats: 150n },
      { kind: 'list' as const, txid: txid('12'), lotCount: 1, amountAtomic: 7n },
    ];
    expect(deriveWalletHistory(cursor, pending).map((entry) => [entry.kind, entry.txid, entry.height, entry.status]))
      .toEqual([
        ['list', txid('13'), null, 'pending'],
        ['buy', txid('11'), 12, 'confirmed'],
        ['claim', txid('10'), 3, 'confirmed'],
        ['list', txid('12'), null, 'confirmed'],
      ]);
  });
});

describe('sales of own lots from public BUY records', () => {
  const block = (records: NonNullable<NoteScanBlock['newCommitments']>, leaves: string[]): NoteScanBlock => ({
    height: 20, hash: 'h', stateRoot: 's', firstLeafIndex: 0, leafCount: leaves.length, leaves, noteRoot: 'r',
    payloads: [], newCommitments: records,
  });
  const buy = (commitment: string, sourceData: Record<string, string | number>) => ({
    leafIndex: 0, commitment, txid: txid('20'), type: 'BUY', sourceData,
  });

  it('keeps only well-formed BUY records of own listings whose commitment is a block leaf, once per lot', () => {
    const own = new Set([LISTING]);
    const records = [
      buy('1', { listingTxid: LISTING, lotIndex: 0, valueAtomic: '10' }),
      buy('2', { listingTxid: LISTING, lotIndex: 0, valueAtomic: '11' }),
      buy('3', { listingTxid: OTHER_LISTING, lotIndex: 1, valueAtomic: '12' }),
      buy('4', { listingTxid: LISTING, lotIndex: -1, valueAtomic: '13' }),
      buy('5', { listingTxid: LISTING, lotIndex: 1, valueAtomic: '1.5' }),
      buy('not-a-leaf', { listingTxid: LISTING, lotIndex: 2, valueAtomic: '14' }),
      buy('6', { listingTxid: LISTING, lotIndex: 3, valueAtomic: '0' }),
    ];
    expect(collectSales([block(records, ['1', '2', '3', '4', '5', '6'])], own, [])).toEqual([
      { listingTxid: LISTING, lotIndex: 0, txid: txid('20'), height: 20, valueAtomic: '10' },
      { listingTxid: LISTING, lotIndex: 3, txid: txid('20'), height: 20, valueAtomic: '0' },
    ]);
  });

  it('does not record a lot again that an earlier block already sold', () => {
    const earlier = [{ listingTxid: LISTING, lotIndex: 0, txid: txid('21'), height: 19, valueAtomic: '10' }];
    const records = [buy('1', { listingTxid: LISTING, lotIndex: 0, valueAtomic: '10' })];
    expect(collectSales([block(records, ['1'])], new Set([LISTING]), earlier)).toEqual(earlier);
  });
});
