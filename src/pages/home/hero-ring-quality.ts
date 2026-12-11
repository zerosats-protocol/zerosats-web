// How many of the ring's dots a device draws. The page starts at full count (or at the second level on a device that
// reports few cores or little memory) and steps down while frames come too slowly; it never steps back up, so the
// ring does not flicker between levels. Below the last level it stops on its current frame: a still picture.
//
// A decision looks at the median frame of a window of at least three frames (Fable review 2026-12-10, M2), so one long
// frame (a module arriving, a font, garbage collection) decides nothing. Every step needs two slow windows in a row
// (second review, finding 2): a busy second that falls at the start of one window, where its few long frames make the
// median, is followed by a normal window and changes nothing. When both windows were far too slow (median over twice
// the line), the step is two levels, so a device slow on every frame, even one over a second each, still settles and
// stops: about seven seconds at three frames a second.
export const QUALITY_LEVELS = [1, .6, .35, .2] as const;

// Time left out of the measure after the page opens: the first frames also load fonts and lay out the page.
export const WARMUP_MS = 500;
// A window holds this many frames, or the frames of one second when they come slower, but never fewer than three.
export const WINDOW_FRAMES = 30;
export const WINDOW_MS = 1_000;
export const MIN_WINDOW_FRAMES = 3;
// Slow windows in a row before any step down (or, at the last level, before the ring stops).
export const SLOW_WINDOWS_TO_STEP = 2;
// A median frame slower than this (under about 45 frames a second) is a slow window.
export const SLOW_FRAME_MS = 22;
// Two windows in a row with a median more than this many times as slow step down two levels instead of one.
export const FAR_TOO_SLOW = 2;
// At the last level, a window whose frames average more than this (under 25 frames a second) counts as slow, and two
// in a row stop the ring (second review, finding 3). The line sits between the steps a 60 Hz screen gives (33.3 ms and
// 50 ms a frame), so a device holding a steady 30 frames a second keeps running.
export const STOP_MEAN_FRAME_MS = 40;
// Devices reporting this many cores or gigabytes of memory, or fewer, start at the second level.
export const LOW_END_CORES = 4;
export const LOW_END_MEMORY_GB = 4;

export interface QualityState {
  level: number;
  warmupLeftMs: number;
  // The frames of the current window (only the first `frames` entries count), reused so no frame allocates.
  window: Float64Array;
  frames: number;
  totalMs: number;
  slowWindows: number;
  // Of those slow windows in a row, how many were far too slow.
  farWindows: number;
  stopped: boolean;
}

export function initialQuality(cores: number | undefined, memoryGb: number | undefined): QualityState {
  const lowEnd = (cores !== undefined && cores <= LOW_END_CORES)
    || (memoryGb !== undefined && memoryGb <= LOW_END_MEMORY_GB);
  return { level: lowEnd ? 1 : 0, warmupLeftMs: WARMUP_MS, window: new Float64Array(WINDOW_FRAMES), frames: 0,
    totalMs: 0, slowWindows: 0, farWindows: 0, stopped: false };
}

// Starts the measure over, as after an idle stretch: a new warm-up and an empty window.
export function restartMeasure(state: QualityState, warmupMs: number): void {
  state.warmupLeftMs = warmupMs;
  state.frames = 0;
  state.totalMs = 0;
  state.slowWindows = 0;
  state.farWindows = 0;
}

// The middle frame; of an even count, the faster of the two middle ones, so a window half made of stall frames is not
// slow on their account.
function medianFrame(state: QualityState): number {
  const frames = state.window.subarray(0, state.frames).sort();
  return frames[(state.frames - 1) >> 1];
}

// Adds one frame that took frameMs since the one before; updates the state in place and returns it.
export function recordFrame(state: QualityState, frameMs: number): QualityState {
  if (state.stopped || !(frameMs > 0)) return state;
  if (state.warmupLeftMs > 0) {
    state.warmupLeftMs -= frameMs;
    return state;
  }
  state.window[state.frames] = frameMs;
  state.frames += 1;
  state.totalMs += frameMs;
  if (state.frames < WINDOW_FRAMES && (state.totalMs < WINDOW_MS || state.frames < MIN_WINDOW_FRAMES)) return state;
  const medianMs = medianFrame(state);
  const meanMs = state.totalMs / state.frames;
  state.frames = 0;
  state.totalMs = 0;
  const last = QUALITY_LEVELS.length - 1;
  const atLast = state.level === last;
  const slow = atLast ? meanMs > STOP_MEAN_FRAME_MS : medianMs > SLOW_FRAME_MS;
  const farTooSlow = !atLast && medianMs > FAR_TOO_SLOW * SLOW_FRAME_MS;
  state.slowWindows = slow ? state.slowWindows + 1 : 0;
  state.farWindows = slow && farTooSlow ? state.farWindows + 1 : 0;
  if (state.slowWindows < SLOW_WINDOWS_TO_STEP) return state;
  const step = state.farWindows >= SLOW_WINDOWS_TO_STEP ? 2 : 1;
  state.slowWindows = 0;
  state.farWindows = 0;
  if (atLast) state.stopped = true;
  else state.level = Math.min(last, state.level + step);
  return state;
}

export function dotsForLevel(totalDots: number, level: number): number {
  return Math.floor(totalDots * QUALITY_LEVELS[Math.min(level, QUALITY_LEVELS.length - 1)]);
}
