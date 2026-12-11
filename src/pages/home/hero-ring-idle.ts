// Idle step-down (Y8): after a while with no pointer or touch on the first screen, the ring draws fewer dots and
// every other frame; any movement brings it back. The share of dots moves gradually, so neither change is a jump:
// dots thin out over a second and a half and come back over half a second.
export const IDLE_AFTER_MS = 30_000;
export const IDLE_SHARE = .6;
const THIN_OUT_MS = 1_500;
const FILL_IN_MS = 500;

export interface IdleState {
  lastActiveMs: number;
  // The share of the dots drawn now, between IDLE_SHARE and 1.
  share: number;
}

export function isIdle(state: IdleState, nowMs: number): boolean {
  return nowMs - state.lastActiveMs >= IDLE_AFTER_MS;
}

// The share after frameMs: towards IDLE_SHARE while idle, towards 1 otherwise.
export function stepIdleShare(state: IdleState, nowMs: number, frameMs: number): number {
  const target = isIdle(state, nowMs) ? IDLE_SHARE : 1;
  const span = 1 - IDLE_SHARE;
  if (state.share > target) return Math.max(target, state.share - span * frameMs / THIN_OUT_MS);
  return Math.min(target, state.share + span * frameMs / FILL_IN_MS);
}

// While idle the ring skips every other frame; the dots keep their speed because motion follows elapsed time.
export function skipsFrame(state: IdleState, nowMs: number, frameIndex: number): boolean {
  return isIdle(state, nowMs) && frameIndex % 2 === 1;
}
