import { describe, expect, it } from 'vitest';
import { validateNotes } from '../src/api/node-scan-validation';
import { getMessage, loadLocale } from '../src/i18n';
import { unrecognizedCommitmentWarning } from '../src/wallet/unrecognized-commitment-warning';

const HASH = 'ab'.repeat(32);
const block = {
  height: 10,
  hash: HASH,
  stateRoot: HASH,
  firstLeafIndex: 4,
  leafCount: 2,
  leaves: ['11', '12'],
  noteRoot: '99',
  payloads: [{ txid: HASH, txIndex: 1, payloadHex: '00ff', extra: true }],
  refunds: [{ listingTxid: HASH, lotIndex: 0, spendingTxid: HASH, commitment: '13' }],
  nullifiers: ['21', '22'],
  mints: [{ txid: HASH, buyerPk: '5', shares: '20', stage: 1, totalPriceSats: '1', allocatedAtomic: '1',
    entitlementIds: ['1'] }],
  claims: [{ txid: HASH, entitlementIds: ['1'] }],
};
const view = (blocks: unknown[]) => ({ height: 10, fromHeight: 10, nextHeight: null, blocks });

describe('/notes/scan validation', () => {
  it('passes the public records and the leaves on to the local scanner and note tree', () => {
    const [checked] = (validateNotes(view([block])) as { blocks: Record<string, unknown>[] }).blocks;
    expect(checked.leaves).toEqual(['11', '12']);
    expect(checked.noteRoot).toBe('99');
    expect(checked.nullifiers).toEqual(['21', '22']);
    expect(checked.refunds).toEqual(block.refunds);
    expect(checked.mints).toEqual(block.mints);
    expect(checked.claims).toEqual(block.claims);
    expect(checked.payloads).toEqual([{ txid: HASH, txIndex: 1, payloadHex: '00ff' }]);
  });

  it('accepts and validates public newCommitments records', () => {
    const newCommitments = [{ leafIndex: 4, commitment: '11', txid: HASH, type: 'note' },
      { leafIndex: 5, commitment: '12', txid: HASH, type: 'note' }];
    const [checked] = (validateNotes(view([{ ...block, newCommitments }])) as {
      blocks: Record<string, unknown>[];
    }).blocks;
    expect(checked.newCommitments).toEqual(newCommitments);
    expect(() => validateNotes(view([{ ...block, newCommitments: [{ ...newCommitments[0], commitment: '0x1' },
      newCommitments[1]] }]))).toThrow('invalid commitment record fields');
    expect(() => validateNotes(view([{ ...block, newCommitments: [{ ...newCommitments[0], leafIndex: 6 },
      newCommitments[1]] }]))).toThrow('invalid commitment record fields');
  });

  it('accepts a REFUND record whose sourceData lists the lot values as decimal strings', () => {
    const refundRecord = { leafIndex: 4, commitment: '11', txid: HASH, type: 'REFUND',
      sourceData: { listingTxid: HASH, lotIndex: 1, shareTableAtomic: ['1000000000000', '1000000000000'] } };
    const second = { leafIndex: 5, commitment: '12', txid: HASH, type: 'TRANSFER' };
    const [checked] = (validateNotes(view([{ ...block, newCommitments: [refundRecord, second] }])) as {
      blocks: Record<string, unknown>[];
    }).blocks;
    expect(checked.newCommitments).toEqual([refundRecord, second]);
    const badList = { ...refundRecord, sourceData: { shareTableAtomic: ['1e12'] } };
    expect(() => validateNotes(view([{ ...block, newCommitments: [badList, second] }])))
      .toThrow('must contain only strings, safe integers and decimal string lists');
  });

  it('shows no warning at zero and the English and Simplified Chinese warning at two', async () => {
    await loadLocale('zh-CN');
    const translate = (locale: string) => (key: string) => getMessage(locale, key);
    expect(unrecognizedCommitmentWarning(0, translate('en'))).toBeNull();
    expect(unrecognizedCommitmentWarning(2, translate('en')))
      .toBe('Some records could not be recognized; your balance may be low. Try another node or retry later.');
    expect(unrecognizedCommitmentWarning(2, translate('zh-CN')))
      .toBe('部分记录未能识别，余额可能偏少，请换节点或稍后重试');
  });

  it('refuses leaves that do not match leafCount and nullifiers that are not field elements', () => {
    expect(() => validateNotes(view([{ ...block, leaves: ['11'] }]))).toThrow('leafCount');
    expect(() => validateNotes(view([{ ...block, nullifiers: ['0x1'] }]))).toThrow('field elements');
  });

  it('refuses a block without its leaves or note root (validator 08w)', () => {
    const { leaves: _leaves, ...withoutLeaves } = block;
    const { noteRoot: _root, ...withoutRoot } = block;
    expect(() => validateNotes(view([withoutLeaves]))).toThrow('field elements');
    expect(() => validateNotes(view([withoutRoot]))).toThrow('noteRoot');
    expect(() => validateNotes(view([{ ...block, noteRoot: null }]))).toThrow('noteRoot');
  });
});
