import { describe, expect, it } from 'vitest';
import { MINING_CAP_BASE_MS, MINING_CAP_PER_BLOCK_MS, STALL_LIMIT_MS, miningCapMs,
  waitForMintWindowEnd } from './e2e/helpers/regtest-mining-wait';

const status = (height: number, active = true, error: string | null = null, targetHeight = 200) => ({
  height,
  mining: { active, error, targetHeight },
});

describe('waitForMintWindowEnd', () => {
  it('succeeds after heights advance and mining ends with the end status visible', async () => {
    const statuses = [status(100), status(150), status(200, false)];
    let visible = false;
    const result = await waitForMintWindowEnd({
      blockCount: 100,
      getStatus: async () => statuses.shift() ?? status(200, false),
      isWindowEndVisible: async () => { visible = !statuses.length; return visible; },
      sleep: async () => undefined,
      now: () => 0,
    });
    expect(result.height).toBe(200);
    expect(visible).toBe(true);
  });

  it('fails immediately with the mining error', async () => {
    await expect(waitForMintWindowEnd({ blockCount: 100, getStatus: async () => status(101, true,
      'generatetoaddress failed'), isWindowEndVisible: async () => false, sleep: async () => undefined,
      now: () => 0 })).rejects.toThrow('generatetoaddress failed');
  });

  it('fails with last height and target after the stall limit', async () => {
    let time = 0;
    await expect(waitForMintWindowEnd({ blockCount: 100, getStatus: async () => status(101, true, null, 201),
      isWindowEndVisible: async () => false, sleep: async milliseconds => { time += milliseconds; },
      now: () => time })).rejects.toThrow('stalled at height 101; target 201');
    expect(time).toBeGreaterThanOrEqual(STALL_LIMIT_MS);
  });

  it('scales the overall cap with the block count', () => {
    expect(miningCapMs(0)).toBe(MINING_CAP_BASE_MS);
    expect(miningCapMs(12_096)).toBe(MINING_CAP_BASE_MS + 12_096 * MINING_CAP_PER_BLOCK_MS);
    expect(miningCapMs(2_000)).toBeLessThan(miningCapMs(4_000));
  });

  it('gives the 12,096-block mint window time at the measured block rate', () => {
    // The 2026-11-20 run: 6,104 blocks generated in 575,497 ms, then the old cap (602,400 ms) ended it at 6,274.
    const measuredMsPerBlock = Math.ceil(575_497 / 6_104);
    expect(measuredMsPerBlock).toBe(95);
    expect(miningCapMs(12_096)).toBe(2_114_400);
    expect(miningCapMs(12_096)).toBeGreaterThan(MINING_CAP_BASE_MS + 12_096 * measuredMsPerBlock);
  });
});
