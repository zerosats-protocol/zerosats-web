import { describe, expect, it } from 'vitest';
import {
  IDLE_AFTER_MS, IDLE_SHARE, isIdle, skipsFrame, stepIdleShare, type IdleState,
} from '../src/pages/home/hero-ring-idle';

const FRAME_MS = 1000 / 60;

function run(state: IdleState, nowMs: number, frames: number): number[] {
  const shares: number[] = [];
  for (let index = 0; index < frames; index += 1) {
    state.share = stepIdleShare(state, nowMs + index * FRAME_MS, FRAME_MS);
    shares.push(state.share);
  }
  return shares;
}

describe('home ring idle step-down', () => {
  it('becomes idle only after a quiet stretch', () => {
    const state = { lastActiveMs: 0, share: 1 };
    expect(isIdle(state, IDLE_AFTER_MS - 1)).toBe(false);
    expect(isIdle(state, IDLE_AFTER_MS)).toBe(true);
  });

  it('thins the dots out gradually, never below the idle share', () => {
    const state = { lastActiveMs: 0, share: 1 };
    const shares = run(state, IDLE_AFTER_MS, 200);
    expect(shares[0]).toBeGreaterThan(.99);
    expect(shares.at(-1)).toBe(IDLE_SHARE);
    // No frame changes the share by more than about one per cent: no visible jump.
    for (let index = 1; index < shares.length; index += 1) {
      expect(Math.abs(shares[index] - shares[index - 1])).toBeLessThan(.015);
    }
  });

  it('fills back in within half a second of movement, without a jump', () => {
    const state = { lastActiveMs: IDLE_AFTER_MS * 2, share: IDLE_SHARE };
    const shares = run(state, IDLE_AFTER_MS * 2, 40);
    expect(shares.at(-1)).toBe(1);
    expect(shares.findIndex((share) => share === 1)).toBeGreaterThan(25);
    for (let index = 1; index < shares.length; index += 1) {
      expect(shares[index] - shares[index - 1]).toBeLessThan(.015);
    }
  });

  it('skips every other frame only while idle', () => {
    const quiet = { lastActiveMs: 0, share: IDLE_SHARE };
    expect([1, 2, 3, 4].map((frame) => skipsFrame(quiet, IDLE_AFTER_MS, frame))).toEqual([true, false, true, false]);
    expect(skipsFrame({ lastActiveMs: 0, share: 1 }, 10, 1)).toBe(false);
  });
});
