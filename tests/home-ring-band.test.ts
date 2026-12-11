import { describe, expect, it } from 'vitest';
import { bandShare } from '../src/pages/home/hero-ring-dots';
import {
  BAND_FULL_SCALE, BAND_SPIN, bandDensity, project, ringLayout, ringRotation, type StageBox,
} from '../src/pages/home/hero-ring-draw';

// The ring's place on a phone (12-11): its own band above the text, from the stage box the page gives it.
const PHONE = { width: 375, height: 647 };
const BAND: StageBox = { left: 0, top: 0, right: 375, bottom: 183 };

// The extremes of the ring proper (the tube at its widest, .2 + .065 / 2), over a full turn and the pointer's (its
// offset runs from -.5 to .5) and the scroll's tilt, projected the way the dots are.
function ringExtent(stage: StageBox, size = PHONE) {
  const layout = ringLayout(size.width, size.height, 0, stage);
  let top = Infinity;
  let bottom = -Infinity;
  let left = Infinity;
  let right = -Infinity;
  for (const [tiltY, scrollY] of [[0, 0], [.5, 0], [-.5, 0], [0, 400]]) {
    for (let time = 0; time < 30_000; time += 500) {
      const rotation = ringRotation(time, 0, tiltY, scrollY, layout);
      for (let around = 0; around < Math.PI * 2; around += Math.PI / 36) {
        for (let tube = 0; tube < Math.PI * 2; tube += Math.PI / 8) {
          const radius = .2325;
          const ring = 1 + radius * Math.cos(tube);
          const [x, y] = project(ring * Math.cos(around), radius * Math.sin(tube), ring * Math.sin(around), rotation,
            layout);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      }
    }
  }
  return { top, bottom, left, right };
}

describe('home ring on a phone', () => {
  it('keeps its wide-screen place when the stage is the whole first screen', () => {
    const wide = ringLayout(1440, 800, 0, { left: 0, top: 0, right: 1440, bottom: 800 });
    expect(wide).toMatchObject({ centerX: 1440 * .67, centerY: 800 * .46, band: null });
    expect(wide).toEqual(ringLayout(1440, 800, 0));
  });

  it('stands in the middle of its band', () => {
    const layout = ringLayout(PHONE.width, PHONE.height, 0, BAND);
    expect(layout.band).toEqual({ top: 0, bottom: 183 });
    expect(layout.centerX).toBe(187.5);
    // Raised a little: the near side of the ring, enlarged by perspective, reaches further down than the far side up.
    const extent = ringExtent(BAND);
    expect((extent.top + extent.bottom) / 2).toBeCloseTo(91.5, -1);
  });

  it('stays inside the band, its fade included, over a full turn and any tilt', () => {
    for (const bottom of [64, 110, 130, 183, 324]) {
      const extent = ringExtent({ left: 0, top: 20, right: 375, bottom: 20 + bottom });
      expect(extent.top, `band ${bottom}`).toBeGreaterThanOrEqual(20);
      expect(extent.bottom, `band ${bottom}`).toBeLessThanOrEqual(20 + bottom);
    }
  });

  it('fills most of the screen width in a tall band, and no more', () => {
    const extent = ringExtent({ left: 0, top: 0, right: 430, bottom: 324 }, { width: 430, height: 767 });
    expect(extent.right - extent.left).toBeGreaterThan(430 * .6);
    expect(extent.left).toBeGreaterThan(0);
    expect(extent.right).toBeLessThan(430);
  });

  it('falls back to the old narrow place without a usable band', () => {
    expect(ringLayout(375, 647, 0, null).band).toBeNull();
    expect(ringLayout(375, 647, 0, { left: 0, top: 0, right: 375, bottom: 40 }).band).toBeNull();
  });

  it('turns faster in a band', () => {
    const band = ringLayout(PHONE.width, PHONE.height, 0, BAND);
    const wide = ringLayout(1440, 800, 0);
    const turn = (layout: typeof band) => {
      const start = ringRotation(0, 0, 0, 0, layout);
      const later = ringRotation(1_000, 0, 0, 0, layout);
      return Math.atan2(later.sinY, later.cosY) - Math.atan2(start.sinY, start.cosY);
    };
    expect(turn(band) / turn(wide)).toBeCloseTo(BAND_SPIN, 5);
  });

  it('draws fewer dots in a small band', () => {
    expect(bandDensity(ringLayout(1440, 800, 0))).toBe(1);
    const tall = ringLayout(430, 767, 0, { left: 0, top: 0, right: 430, bottom: 324 });
    expect(tall.scale).toBeGreaterThanOrEqual(BAND_FULL_SCALE);
    expect(bandDensity(tall)).toBe(1);
    const short = ringLayout(360, 635, 0, { left: 0, top: 0, right: 360, bottom: 74 });
    expect(bandDensity(short)).toBeGreaterThan(.2);
    expect(bandDensity(short)).toBeLessThan(.5);
  });
});

describe('the fade at the band edges', () => {
  const band = { top: 100, bottom: 300 };

  it('leaves dots whole with no band and well inside one', () => {
    expect(bandShare(null, -50)).toBe(1);
    expect(bandShare(band, 200)).toBe(1);
  });

  it('draws nothing at or past the edges', () => {
    for (const y of [0, 99, 100, 296, 300, 400]) expect(bandShare(band, y), String(y)).toBe(0);
  });

  it('fades in over the last px inside', () => {
    expect(bandShare(band, 108)).toBeCloseTo(.5, 5);
    expect(bandShare(band, 288)).toBeCloseTo(.5, 5);
  });
});
