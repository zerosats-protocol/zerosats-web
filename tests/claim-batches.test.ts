import { describe, expect, it } from 'vitest';
import { claimOwnerId, reconcileClaimSelection, selectClaimBatches, splitClaimRecords }
  from '../src/wallet/claim-batches';
import { claimOwnerSpendKey } from '../src/wallet/claim-owner-selection';
import { MAX_CLAIM_RECORDS } from 'zerosats-validator/consensus/params';

describe('claim record batching', () => {
  it('excludes an unchecked reward even when it has the same owner as the selected mint', () => {
    const records = [
      { id: 'mint', ownerId: 'buyer', amountAtomic: 10_000n },
      { id: 'reward', ownerId: 'buyer', amountAtomic: 1_111n },
    ];

    expect(selectClaimBatches(records, ['mint']).map((batch) => batch.map((record) => record.id)))
      .toEqual([['mint']]);
    expect(selectClaimBatches(records, ['reward']).map((batch) => batch.map((record) => record.id)))
      .toEqual([['reward']]);
  });

  it('keeps a reward unchecked when pending records refresh and removes records no longer pending', () => {
    expect(reconcileClaimSelection([], ['mint', 'reward'], []))
      .toEqual(['mint', 'reward']);
    expect(reconcileClaimSelection(['mint', 'reward'], ['mint', 'reward'], ['mint']))
      .toEqual(['mint']);
    expect(reconcileClaimSelection(['mint', 'reward'], ['reward'], ['mint']))
      .toEqual([]);
  });

  it('maps MINT claims to buyer keys and referral rewards to their owner keys', () => {
    expect(claimOwnerId({ mintKeyIndex: 4, buyerPk: 'mint-buyer', ownerPk: 'other' })).toBe('mint-buyer');
    expect(claimOwnerId({ ownerPk: 'identity-owner', buyerPk: 'referred-buyer' })).toBe('identity-owner');
  });

  it('keeps a batch at the validator record limit', () => {
    const records = Array.from({ length: MAX_CLAIM_RECORDS }, (_, index) => index);

    expect(splitClaimRecords(records)).toEqual([records]);
  });

  it('starts a new batch when the validator record limit is exceeded', () => {
    const records = Array.from({ length: MAX_CLAIM_RECORDS + 1 }, (_, index) => index);
    const batches = splitClaimRecords(records);

    expect(batches.map((batch) => batch.length)).toEqual([MAX_CLAIM_RECORDS, 1]);
    expect(batches[1]).toEqual([MAX_CLAIM_RECORDS]);
  });
});

describe('claim owner batching', () => {
  it('selects a MINT key or the identity key for reward owners and rejects an unknown owner', () => {
    const identityKey = { ownerPk: 'identity-owner', spendSecret: 'identity-secret' };
    const mintKey = { ownerPk: 'mint-owner', spendSecret: 'mint-secret' };
    expect(claimOwnerSpendKey('mint-owner', identityKey, [mintKey])).toEqual(mintKey);
    expect(claimOwnerSpendKey('identity-owner', identityKey, [mintKey])).toEqual(identityKey);
    expect(() => claimOwnerSpendKey('unknown-owner', identityKey, [mintKey]))
      .toThrow(expect.objectContaining({ code: 'CLAIM_OWNER_KEY_NOT_FOUND' }));
  });

  it('starts a new batch at a fifth distinct owner, keeping several records of one owner together', () => {
    const records = [
      { id: 'a1', owner: 'A' }, { id: 'b1', owner: 'B' }, { id: 'a2', owner: 'A' },
      { id: 'c1', owner: 'C' }, { id: 'd1', owner: 'D' }, { id: 'e1', owner: 'E' }, { id: 'd2', owner: 'D' },
    ];
    expect(splitClaimRecords(records, (record) => record.owner).map((batch) => batch.map((record) => record.id)))
      .toEqual([['a1', 'b1', 'a2', 'c1', 'd1'], ['e1', 'd2']]);
  });

  it('batches six one-owner MINT records as four and two', () => {
    const records = ['m0', 'm1', 'm2', 'm3', 'm4', 'm5'];
    expect(splitClaimRecords(records, (record) => record).map((batch) => batch.length)).toEqual([4, 2]);
  });
});
