import { beforeEach, describe, expect, it } from 'vitest';
import { nextViewKeyIndex } from 'zerosats-validator/consensus/browser';
import {
  getUsedViewKeyIndexes,
  getUsedVoucherKeyIndexes,
  recordUsedViewKeyIndex,
  recordUsedVoucherKeyIndex,
  reserveNextViewKeyIndex,
} from '../src/wallet/view-key-indexes';

const storageValues = new Map<string, string>();

beforeEach(() => {
  storageValues.clear();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storageValues.get(key) ?? null,
      setItem: (key: string, value: string) => storageValues.set(key, value),
    },
  });
});

describe('view key index storage', () => {
  it('isolates network and wallet identity namespaces', async () => {
    const first = await reserveNextViewKeyIndex('regtest', { ownerPk: 'owner-a' });
    expect(first.keyIndex).toBe(nextViewKeyIndex([]));
    expect(first.keyIndex).toBe(1);
    expect(await getUsedViewKeyIndexes('regtest', { ownerPk: 'owner-b' })).toEqual([]);
    expect(await getUsedViewKeyIndexes('signet', { ownerPk: 'owner-a' })).toEqual([]);
  });

  it('increments indexes and never allocates reserved index zero', async () => {
    const wallet = { zsatAddress: 'rzsat1wallet' };
    expect(nextViewKeyIndex([1, 2])).toBe(3);
    const first = await reserveNextViewKeyIndex('regtest', wallet);
    expect(first.keyIndex).toBe(nextViewKeyIndex([]));
    expect(first.keyIndex).toBe(1);
    expect(await reserveNextViewKeyIndex('regtest', wallet)).toMatchObject({
      keyIndex: nextViewKeyIndex([1]),
      usedViewKeyIndexes: [1, nextViewKeyIndex([1])],
    });
    expect(await reserveNextViewKeyIndex('regtest', wallet)).toMatchObject({
      keyIndex: nextViewKeyIndex([1, 2]),
      usedViewKeyIndexes: [1, 2, nextViewKeyIndex([1, 2])],
    });
  });

  it('ignores corrupted stored values', async () => {
    const wallet = { ownerPk: 'owner-corrupt' };
    await reserveNextViewKeyIndex('regtest', wallet);
    const [storageKey] = storageValues.keys();
    storageValues.set(storageKey, '{bad json');
    expect(await getUsedViewKeyIndexes('regtest', wallet)).toEqual([]);
  });

  it('records an index only when told the transaction was broadcast, once per index', async () => {
    const wallet = { ownerPk: 'owner-broadcast' };
    expect(await getUsedViewKeyIndexes('regtest', wallet)).toEqual([]);
    expect(await recordUsedViewKeyIndex('regtest', wallet, 1)).toEqual([1]);
    expect(await recordUsedViewKeyIndex('regtest', wallet, 1)).toEqual([1]);
    expect(await recordUsedViewKeyIndex('regtest', wallet, 4)).toEqual([1, 4]);
    await expect(recordUsedViewKeyIndex('regtest', wallet, 0)).rejects.toThrow();
  });

  it('keeps voucher-buy key indexes apart from view-key indexes and allows index 0', async () => {
    const wallet = { ownerPk: 'owner-vouchers' };
    expect(await recordUsedVoucherKeyIndex('regtest', wallet, 0)).toEqual([0]);
    expect(await recordUsedVoucherKeyIndex('regtest', wallet, 1)).toEqual([0, 1]);
    expect(await getUsedVoucherKeyIndexes('regtest', wallet)).toEqual([0, 1]);
    expect(await getUsedViewKeyIndexes('regtest', wallet)).toEqual([]);
    await expect(recordUsedVoucherKeyIndex('regtest', wallet, -1)).rejects.toThrow('whole number');
  });
});
