import { describe, expect, it } from 'vitest';
import {
  dotsForLevel, initialQuality, QUALITY_LEVELS, recordFrame, restartMeasure, WARMUP_MS, WINDOW_FRAMES,
  type QualityState,
} from '../src/pages/home/hero-ring-quality';

const FRAME_60_MS = 1000 / 60;

function run(state: QualityState, frameMs: number, durationMs: number): QualityState {
  for (let elapsed = 0; elapsed < durationMs; elapsed += frameMs) recordFrame(state, frameMs);
  return state;
}

const warmed = () => run(initialQuality(8, 8), FRAME_60_MS, WARMUP_MS);

describe('home ring quality', () => {
  it('starts low-end devices one level down', () => {
    expect(initialQuality(8, 8).level).toBe(0);
    expect(initialQuality(undefined, undefined).level).toBe(0);
    expect(initialQuality(4, 8).level).toBe(1);
    expect(initialQuality(8, 2).level).toBe(1);
  });

  it('keeps the full count at 60 frames a second', () => {
    const state = run(warmed(), FRAME_60_MS, 30_000);
    expect(state.level).toBe(0);
    expect(state.stopped).toBe(false);
  });

  it('leaves the first moments out of the measure', () => {
    const state = run(initialQuality(8, 8), 40, WARMUP_MS);
    expect(state.level).toBe(0);
    expect(state.frames).toBe(0);
  });

  it('does not let a lone stall decide a window, even at its start', () => {
    const state = warmed();
    recordFrame(state, 1_500);
    run(state, FRAME_60_MS, 2_000);
    expect(state.level).toBe(0);
  });

  it('does not step down for one 600 ms frame among 60', () => {
    const state = run(warmed(), FRAME_60_MS, 30 * FRAME_60_MS);
    recordFrame(state, 600);
    run(state, FRAME_60_MS, 30 * FRAME_60_MS);
    expect(state.level).toBe(0);
  });

  it('stays at the first level through a 600 ms stall every 1.5 seconds, four times over', () => {
    const state = warmed();
    for (let stall = 0; stall < 4; stall += 1) {
      run(state, FRAME_60_MS, 1_500);
      recordFrame(state, 600);
    }
    run(state, FRAME_60_MS, 1_500);
    expect(state.level).toBe(0);
    expect(state.stopped).toBe(false);
  });

  it('steps down only after two slow windows in a row, and never back up', () => {
    const state = warmed();
    run(state, 30, 30 * 30);
    expect(state.level).toBe(0);
    run(state, 30, 30 * 30);
    expect(state.level).toBe(1);
    run(state, FRAME_60_MS, 10_000);
    expect(state.level).toBe(1);
  });

  it('settles a device at about three frames a second within a few seconds, on a still picture', () => {
    const state = run(initialQuality(8, 8), 300, WARMUP_MS + 8_000);
    expect(state.level).toBe(QUALITY_LEVELS.length - 1);
    expect(state.stopped).toBe(true);
    expect(recordFrame(state, FRAME_60_MS).stopped).toBe(true);
  });

  it('also stops a device slower than a second a frame', () => {
    // Three frames a window, six windows: two to step down two levels, two more, two to stop.
    const state = run(initialQuality(8, 8), 1_200, WARMUP_MS + 6 * 3 * 1_200 + 1_200);
    expect(state.stopped).toBe(true);
  });

  // Second review, finding 2: a busy stretch of a few long frames that falls at the start of a window makes that
  // window's median; wherever it falls, it must not step down on its own.
  it.each([
    ['two 600 ms frames', 2, 600],
    ['three 450 ms frames', 3, 450],
    ['four 250 ms frames', 4, 250],
    ['nine 120 ms frames', 9, 120],
  ])('does not step down for %s, wherever they fall in a window', (_name, count, frameMs) => {
    for (let offset = 0; offset < WINDOW_FRAMES; offset += 1) {
      const state = run(warmed(), FRAME_60_MS, offset * FRAME_60_MS);
      for (let frame = 0; frame < count; frame += 1) recordFrame(state, frameMs);
      run(state, FRAME_60_MS, 3_000);
      expect([offset, state.level]).toEqual([offset, 0]);
    }
  });

  it('steps down two levels only after two far-too-slow windows in a row', () => {
    const state = warmed();
    run(state, 60, 1_000);
    expect(state.level).toBe(0);
    run(state, 60, 1_000);
    expect(state.level).toBe(2);
  });

  // Second review, finding 3: a 60 Hz screen gives 33.3 ms frames at a steady 30 frames a second.
  it('keeps a device at a steady 30 frames a second running at the last level', () => {
    const state = warmed();
    state.level = QUALITY_LEVELS.length - 1;
    run(state, 1000 / 30, 30_000);
    expect(state.stopped).toBe(false);
  });

  it('stops at the last level once frames average more than 40 ms, two windows in a row', () => {
    const state = warmed();
    state.level = QUALITY_LEVELS.length - 1;
    for (let frame = 0; frame < 2 * WINDOW_FRAMES; frame += 1) recordFrame(state, frame % 2 === 0 ? 1000 / 30 : 50);
    expect(state.stopped).toBe(true);
  });

  it('does not stop at the last level for one stall at 30 frames a second', () => {
    const state = warmed();
    state.level = QUALITY_LEVELS.length - 1;
    run(state, 1000 / 30, 15 * 1000 / 30);
    recordFrame(state, 600);
    run(state, 1000 / 30, 10_000);
    expect(state.stopped).toBe(false);
  });

  it('starts over after an idle stretch', () => {
    const state = run(warmed(), 30, 30 * 30);
    expect(state.slowWindows).toBe(1);
    restartMeasure(state, WARMUP_MS);
    expect(state.slowWindows).toBe(0);
    expect(state.warmupLeftMs).toBe(WARMUP_MS);
  });

  it('draws a share of the dots for each level', () => {
    expect(dotsForLevel(9_500, 0)).toBe(9_500);
    expect(dotsForLevel(9_500, 1)).toBe(5_700);
    expect(dotsForLevel(9_500, 3)).toBe(1_900);
    expect(dotsForLevel(9_500, 9)).toBe(1_900);
  });
});
