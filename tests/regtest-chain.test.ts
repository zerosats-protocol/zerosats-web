import { describe, expect, it } from 'vitest';
import { getRegtestMiningBatches } from '../src/server/regtest-chain';

describe('regtest mining batches', () => {
  it('keeps every generatetoaddress request within 1000 blocks', () => {
    expect(getRegtestMiningBatches(2_501)).toEqual([1_000, 1_000, 501]);
    expect(getRegtestMiningBatches(1_000)).toEqual([1_000]);
    expect(getRegtestMiningBatches(0)).toEqual([]);
  });
});

describe('regtest mining batch timing', () => {
  it('records generation and follower wait durations from concrete clock readings', async () => {
    const { recordRegtestMiningBatch } = await import('../src/server/regtest-chain');
    let clock = 1_000;
    const startedAt = clock;
    clock = 1_425;
    const generatedAt = clock;
    clock = 2_100;
    expect(recordRegtestMiningBatch(1_000, startedAt, generatedAt, clock)).toEqual({
      height: 1_000,
      generateMs: 425,
      followerWaitMs: 675,
    });
  });
});
