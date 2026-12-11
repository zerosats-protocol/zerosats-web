import { useLayoutEffect } from 'preact/hooks';

// The title opens as noise and settles part by part. The noise is drawn over the real text, which keeps its place
// (hidden meanwhile), so nothing moves; both are hidden from screen readers, which read the title from a separate
// visually hidden copy (HomeHero).
const FRAME_MS = 38;
// Frames before the first part starts, between parts, and per character.
const FIRST_PART_DELAY_FRAMES = 6;
const PART_DELAY_FRAMES = 9;
const FRAMES_PER_CHARACTER = 3;
// Frames a part keeps showing its final text before the next part may finish.
const SETTLE_FRAMES = 2;
const LATIN_NOISE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// Played once per visit: coming back to the home page from another page shows the title at once (Y4).
let titleRevealed = false;

// The characters the noise is drawn from: letters of the locale's own dictionary text for scripts whose fonts load
// by character range, so the noise never falls back to another font; A–Z for Latin.
export function scrambleNoisePool(sample: string): string {
  const letters = Array.from(new Set(Array.from(sample).filter((character) => /[\p{L}]/u.test(character)
    && !/[\p{Script=Latin}]/u.test(character))));
  return letters.length > 0 ? letters.join('') : LATIN_NOISE;
}

// The text a part shows at a frame: the final characters up to the reveal point, noise after it.
export function scrambledText(finalText: string, partIndex: number, frame: number, noise: string,
  random: () => number = Math.random): string {
  const start = FIRST_PART_DELAY_FRAMES + partIndex * PART_DELAY_FRAMES;
  const pool = Array.from(noise);
  return Array.from(finalText).map((character, index) => {
    // Spaces and punctuation stay: a narrow full stop replaced by a wide glyph would push the line wider.
    if (/[\s\p{P}]/u.test(character) || frame > start + index * FRAMES_PER_CHARACTER) return character;
    return pool[Math.floor(random() * pool.length)];
  }).join('');
}

export function scrambleFrameCount(parts: readonly string[]): number {
  const last = parts.length - 1;
  const lastLength = Array.from(parts[last] ?? '').length;
  return FIRST_PART_DELAY_FRAMES + last * PART_DELAY_FRAMES + lastLength * FRAMES_PER_CHARACTER + SETTLE_FRAMES;
}

// The frame the reveal is at after elapsedMs, and whether it is over. Counted from the time, not from the ticks: a
// slow device skips frames and still ends on time, never later than the designed length (Fable review 2026-12-10, L2).
export function scrambleProgress(parts: readonly string[], elapsedMs: number): { frame: number; done: boolean } {
  const frame = Math.floor(elapsedMs / FRAME_MS);
  return { frame, done: frame > scrambleFrameCount(parts) };
}

// Runs the reveal on the elements marked [data-hero-noise] inside the title, in order; the root gets is-scrambling
// while it runs. Nothing happens with reduced motion, after the first reveal of the visit, or for a title shown whole
// (no parts: the reveal is then left for a later title). The first frame is written before the page paints, so the
// title never shows, disappears and comes back as noise.
export function useHeroScramble(root: { current: HTMLElement | null }, parts: readonly string[], noise: string) {
  const key = parts.join('\u0000');
  useLayoutEffect(() => {
    const element = root.current;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!element || reduced || titleRevealed || parts.length === 0) return;
    titleRevealed = true;
    const targets = Array.from(element.querySelectorAll<HTMLElement>('[data-hero-noise]'));
    const startMs = performance.now();
    const show = (frame: number) => targets.forEach((target, index) => {
      target.textContent = scrambledText(parts[index] ?? '', index, frame, noise);
    });
    let timer = 0;
    const finish = () => {
      window.clearInterval(timer);
      element.classList.remove('is-scrambling');
      for (const target of targets) target.textContent = '';
    };
    show(0);
    element.classList.add('is-scrambling');
    timer = window.setInterval(() => {
      const { frame, done } = scrambleProgress(parts, performance.now() - startMs);
      if (done) finish();
      else show(frame);
    }, FRAME_MS);
    return finish;
    // The parts are compared by their joined text (key): a new array with the same words is not a new title.
  }, [key, noise]);
}
