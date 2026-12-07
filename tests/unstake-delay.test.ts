import { describe, expect, it } from 'vitest';
import { UNSTAKE_DELAY_BLOCKS } from 'zerosats-validator/wallet-browser';
import { unstakeDelayCopy } from '../src/node/unstake-delay';

describe('unstake delay copy', () => {
  it('reads the validator delay and states it in days', () => {
    expect(UNSTAKE_DELAY_BLOCKS).toBe(2016);
    expect(unstakeDelayCopy(UNSTAKE_DELAY_BLOCKS, 'en')).toEqual({ blocks: '2,016', days: '14' });
    expect(unstakeDelayCopy(144, 'zh-CN')).toEqual({ blocks: '144', days: '1' });
  });
});
