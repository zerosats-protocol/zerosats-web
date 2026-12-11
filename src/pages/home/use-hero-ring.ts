import type { RefObject } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { HeroRing } from './hero-ring';

export interface HeroRingRefs {
  host: RefObject<HTMLElement | null>;
  back: RefObject<HTMLCanvasElement | null>;
  front: RefObject<HTMLCanvasElement | null>;
  grain: RefObject<HTMLCanvasElement | null>;
  title: RefObject<HTMLElement | null>;
}

// The longest wait for an idle moment, and the wait where the browser has no idle callback. On a busy phone (the
// title's reveal runs at the same time) the idle moment came late, and the static mark stood in for the ring for up
// to the whole wait: there 400 ms still lets the title paint first (12-11). A wide screen keeps the longer wait, so
// the ring's start stays out of the page's first load there (it added about 40 ms of blocking time at 4x slowdown).
const IDLE_TIMEOUT_MS = 1_500;
const PHONE_IDLE_TIMEOUT_MS = 400;
const PHONE = '(max-width: 900px)';
const NO_IDLE_CALLBACK_MS = 300;

function whenIdle(callback: () => void): number {
  const idle = (window as Partial<Window>).requestIdleCallback;
  const timeout = window.matchMedia(PHONE).matches ? PHONE_IDLE_TIMEOUT_MS : IDLE_TIMEOUT_MS;
  if (idle) return idle.call(window, callback, { timeout });
  return window.setTimeout(callback, NO_IDLE_CALLBACK_MS);
}

function cancelIdle(request: number) {
  const cancel = (window as Partial<Window>).cancelIdleCallback;
  if (cancel) cancel.call(window, request);
  else window.clearTimeout(request);
}

// Starts the particle ring once its module has loaded (a separate file, fetched after the first paint) and sends
// it a shock wave whenever a new block arrives. Until then, and if the module or canvas fails, the static brand mark
// stays in its place.
export function useHeroRing(refs: HeroRingRefs, height: number) {
  const ring = useRef<HeroRing | null>(null);
  const lastHeight = useRef(height);

  useEffect(() => {
    let cancelled = false;
    let idleRequest = 0;
    void import('./hero-ring').then(({ startHeroRing }) => {
      // Once the browser is idle after the first paint: the title is painted before the ring's first frame.
      idleRequest = whenIdle(() => {
        const { host, back, front, grain, title } = refs;
        if (cancelled || !host.current || !back.current || !front.current || !grain.current) return;
        ring.current = startHeroRing({ host: host.current, back: back.current, front: front.current,
          grain: grain.current, title: title.current });
      });
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      cancelIdle(idleRequest);
      ring.current?.destroy();
      ring.current = null;
    };
  }, []);

  useEffect(() => {
    if (height > lastHeight.current) ring.current?.blockPulse();
    lastHeight.current = height;
  }, [height]);
}
