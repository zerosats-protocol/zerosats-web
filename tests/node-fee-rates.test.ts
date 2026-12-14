import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NodeApiClient } from '../src/api/node-client';
import { displayFeeRate, readFeeRates } from '../src/api/node-fee-rates';

const never = () => new Promise<number>(() => undefined);
let host = 0;

function feeNode(answer: () => Promise<number>): NodeApiClient {
  host += 1;
  return { url: `https://node-${host}.test`, fees: async () => {
    const rate = { feeRateSatPerVb: await answer(), estimated: true };
    return { targets: { 1: rate, 3: rate, 6: rate } };
  } } as unknown as NodeApiClient;
}

describe('the fee rate a page shows', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('is the highest the nodes report, as at signing', async () => {
    expect((await displayFeeRate([feeNode(async () => 2), feeNode(async () => 5)])).feeRateSatPerVb).toBe(5);
  });

  it('waits only briefly for a silent node, and takes in what it said within the last minute', async () => {
    let answer: () => Promise<number> = async () => 5;
    const slow = feeNode(() => answer());
    const fast = feeNode(async () => 2);
    // Signing waited for the slow node; the page read after it does not.
    await readFeeRates([fast, slow]);
    answer = never;
    const shown = displayFeeRate([fast, slow]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await shown).feeRateSatPerVb).toBe(5);
    vi.setSystemTime(Date.now() + 60_000);
    const later = displayFeeRate([fast, slow]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await later).feeRateSatPerVb).toBe(2);
  });

  it('fails when no node answers', async () => {
    const offline = feeNode(async () => { throw new Error('no answer'); });
    await expect(displayFeeRate([offline])).rejects.toThrow('no answer');
  });
});
