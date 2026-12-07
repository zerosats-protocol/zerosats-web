import { describe, expect, it } from 'vitest';
import { withAgreedBuyPrices } from '../src/api/buy-price-agreement';
import type { ScannedNote } from '../src/wallet/scan-cursor';

function buyNote(commitment: string, height: number, unitPriceSats?: string): ScannedNote {
  return { commitment, height, spent: false, kind: 'BUY', ...(unitPriceSats === undefined ? {} : { unitPriceSats }) };
}

// A node whose one-block scan reports the given unit price for each commitment; `fail` makes it not answer.
function node(prices: Record<string, string | undefined>, fail = false) {
  const calls: number[] = [];
  return {
    calls,
    client: {
      notesScan: async (height: number) => {
        calls.push(height);
        if (fail) throw new Error('offline');
        return { blocks: [{ height, newCommitments: Object.entries(prices).map(([commitment, unitPriceSats]) => ({
          commitment, sourceData: unitPriceSats === undefined ? {} : { unitPriceSats },
        })) }] };
      },
    },
  } as never as { calls: number[]; client: never };
}

describe('BUY unit price agreement', () => {
  it('keeps the price when every agreeing node reports the same value', async () => {
    const notes = await withAgreedBuyPrices([buyNote('c1', 100, '12')], [node({ c1: '12' }), node({ c1: '12' })]);
    expect(notes[0].unitPriceSats).toBe('12');
  });

  it('drops the price when one node differs or lacks the field (an older node)', async () => {
    const differs = await withAgreedBuyPrices([buyNote('c2', 101, '12')], [node({ c2: '12' }), node({ c2: '13' })]);
    expect(differs[0].unitPriceSats).toBeUndefined();
    const older = await withAgreedBuyPrices([buyNote('c3', 102, '12')], [node({ c3: '12' }), node({ c3: undefined })]);
    expect(older[0].unitPriceSats).toBeUndefined();
    expect(older[0].commitment).toBe('c3');
  });

  it('shows no price now when a node does not answer, and asks again on the next read', async () => {
    const first = await withAgreedBuyPrices([buyNote('c4', 103, '12')], [node({ c4: '12' }), node({}, true)]);
    expect(first[0].unitPriceSats).toBeUndefined();
    const second = await withAgreedBuyPrices([buyNote('c4', 103, '12')], [node({ c4: '12' }), node({ c4: '12' })]);
    expect(second[0].unitPriceSats).toBe('12');
  });

  it('asks each node once per note per page load', async () => {
    const reader = node({ c5: '12' });
    await withAgreedBuyPrices([buyNote('c5', 104, '12')], [reader]);
    await withAgreedBuyPrices([buyNote('c5', 104, '12')], [reader]);
    expect(reader.calls).toEqual([104]);
  });

  it('shows no price without an agreeing node, and leaves notes without a price untouched', async () => {
    expect((await withAgreedBuyPrices([buyNote('c6', 105, '12')], []))[0].unitPriceSats).toBeUndefined();
    const plain = buyNote('c7', 106);
    expect(await withAgreedBuyPrices([plain], [node({})])).toEqual([plain]);
  });
});
