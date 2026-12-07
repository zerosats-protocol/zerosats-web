import { describe, expect, it } from 'vitest';
import { runRegtestMiningJob, type MiningJob } from '../src/server/regtest-mining';

describe('runRegtestMiningJob', () => {
  it('records each batch height and durations from an injected clock', async () => {
    const job: MiningJob = { targetHeight: 1_500, active: true, error: null, batches: [] };
    let height = 0;
    let clock = 10_000;
    await runRegtestMiningJob(job, {
      getHeight: async () => height,
      mineBatch: async blocks => { height += blocks; clock += blocks === 1_000 ? 400 : 250; },
      syncFollower: async () => { clock += 600; },
      now: () => clock,
    });
    expect(job).toEqual({
      targetHeight: 1_500,
      active: false,
      error: null,
      batches: [
        { height: 1_000, generateMs: 400, followerWaitMs: 600 },
        { height: 1_500, generateMs: 250, followerWaitMs: 600 },
      ],
    });
  });
});
