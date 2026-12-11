import { HeroTextBoxes } from './hero-ring-boxes';
import { HeroPointer } from './hero-ring-pointer';
import { createGlowSprite, drawDots } from './hero-ring-dots';
import {
  bandDensity, createParticles, drawBeam, drawGrain, drawOrbits, drawWaves, easeOut, ringLayout, ringRotation,
  type Particle, type ShockWave,
} from './hero-ring-draw';
import { isIdle, skipsFrame, stepIdleShare, type IdleState } from './hero-ring-idle';
import { dotsForLevel, initialQuality, recordFrame, restartMeasure, type QualityState } from './hero-ring-quality';

// The particle ring of the home page's first screen. Loaded after the first paint (HomeHero imports it), so none of
// this counts against the first page load. It stops drawing whenever the first screen is out of view or the tab is
// hidden, draws one still frame with reduced motion, steps down on slow devices (hero-ring-quality.ts) and while
// nobody moves over it (hero-ring-idle.ts), and leaves the static mark in place when canvas is unavailable.
export interface HeroRingElements {
  host: HTMLElement;
  back: HTMLCanvasElement;
  front: HTMLCanvasElement;
  grain: HTMLCanvasElement;
  title: HTMLElement | null;
}

export interface HeroRing {
  // A new block: a shock wave from the ring's centre.
  blockPulse(): void;
  destroy(): void;
}

const WIDE_DOTS = 9_500;
// A phone's ring is smaller than a wide one, in its own band: a few more dots than before make it denser and brighter
// (12-11); the quality steps still thin them out on a slow phone.
const NARROW_DOTS = 3_800;
const NARROW_WIDTH = 900;
const MAX_PIXEL_RATIO = 2;
// Seconds after which every dot has arrived and the beam is drawn in full: the still frame and a repeat visit.
const SETTLED_S = 4;
// The orbit lines and the beam come in after the dots have mostly arrived.
const SKELETON_DELAY_S = 1.5;
const SKELETON_FADE_S = 1.1;
const FRAME_60_MS = 1000 / 60;
// The longest step one frame may move the dots: after a stall they continue, they do not jump.
const MAX_FRAME_STEPS = 3;
// While the ring runs, the text boxes are read again this often: text can move without changing size (the readout
// filling in above the body), which no ResizeObserver reports.
const TEXT_READ_MS = 500;
// After an idle stretch the frame measure starts over, leaving out the first moments back at full rate.
const RESUME_WARMUP_MS = 500;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

// The spiral-in plays once per visit (Y4): coming back from another page shows the ring already formed.
let introPlayed = false;

class HeroRingController implements HeroRing {
  private readonly motion = window.matchMedia(REDUCED_MOTION);
  private reduced = this.motion.matches;
  private readonly dots: Particle[];
  private readonly glow = createGlowSprite();
  private startMs: number;
  private sized = false;
  private width: number;
  private height: number;
  private pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  private pulse = 0;
  private tilt = { x: 0, y: 0 };
  private readonly pointer: HeroPointer;
  private waves: ShockWave[] = [];
  private quality: QualityState;
  private idle: IdleState;
  private lastMs = 0;
  private textReadMs = 0;
  private frameIndex = 0;
  private frameRequest = 0;
  private inView = true;
  // Clicks and taps that sent a shock wave, and new blocks that did, for the page tests.
  private wavesSent = 0;
  private pulsesSent = 0;
  private readonly visibility: IntersectionObserver;
  private readonly sizes: ResizeObserver;
  private readonly text: HeroTextBoxes;

  constructor(private readonly elements: HeroRingElements, private readonly back: CanvasRenderingContext2D,
    private readonly front: CanvasRenderingContext2D) {
    const { host } = elements;
    const navigatorInfo = navigator as Navigator & { deviceMemory?: number };
    this.width = host.clientWidth;
    this.height = host.clientHeight;
    this.quality = initialQuality(navigator.hardwareConcurrency, navigatorInfo.deviceMemory);
    this.dots = createParticles(this.width < NARROW_WIDTH ? NARROW_DOTS : WIDE_DOTS);
    this.startMs = performance.now() - (introPlayed || this.reduced ? SETTLED_S * 1000 : 0);
    this.idle = { lastActiveMs: performance.now(), share: 1 };
    introPlayed = true;
    this.visibility = new IntersectionObserver((entries) => {
      this.inView = entries.some((entry) => entry.isIntersecting);
      if (this.inView) this.run();
      else this.pause();
    });
    this.sizes = new ResizeObserver(this.onResize);
    // A still ring is drawn again when the text moves; a running one picks the boxes up on its next frame.
    this.pointer = new HeroPointer({ element: host, still: () => this.reduced || this.quality.stopped,
      active: () => this.active(), wave: (point) => this.sendWave(point),
      size: () => ({ width: this.width, height: this.height }) });
    this.text = new HeroTextBoxes(host, elements.title, () => {
      if (this.reduced || this.quality.stopped) this.draw(performance.now(), FRAME_60_MS);
    });
  }

  start() {
    const { host } = this.elements;
    this.pointer.listen();
    document.addEventListener('visibilitychange', this.onVisibility);
    this.motion.addEventListener('change', this.onMotionChange);
    this.visibility.observe(host);
    this.resize();
    this.sizes.observe(host);
    this.text.observe();
    if (this.reduced) this.report('static');
    else this.run();
    host.classList.add('is-ring-ready');
  }

  blockPulse() {
    if (this.reduced || this.quality.stopped) return;
    const layout = ringLayout(this.width, this.height, 0, this.text.stage);
    this.waves.push({ x: layout.centerX, y: layout.centerY, startMs: performance.now() });
    this.pulsesSent += 1;
    this.elements.host.dataset.ringPulses = String(this.pulsesSent);
  }

  destroy() {
    const { host } = this.elements;
    this.pause();
    this.visibility.disconnect();
    this.sizes.disconnect();
    this.text.disconnect();
    this.motion.removeEventListener('change', this.onMotionChange);
    this.pointer.stop();
    // The host may outlive the ring (a page test holds it after the page left): it says the ring is gone.
    this.report('destroyed');
    document.removeEventListener('visibilitychange', this.onVisibility);
    host.classList.remove('is-ring-ready');
  }

  private readonly resize = () => {
    const { host } = this.elements;
    this.width = host.clientWidth;
    this.height = host.clientHeight;
    for (const canvas of [this.elements.back, this.elements.front]) {
      canvas.width = Math.round(this.width * this.pixelRatio);
      canvas.height = Math.round(this.height * this.pixelRatio);
      canvas.getContext('2d')?.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    }
    drawGrain(this.elements.grain, this.width, this.height);
    this.sized = true;
    this.text.read();
  };

  // The first observation repeats the size start() has just set: only a real change resizes (hint 13).
  private readonly onResize = () => {
    const { host } = this.elements;
    if (this.sized && host.clientWidth === this.width && host.clientHeight === this.height) return;
    this.resize();
  };


  private dotCount(): number {
    return Math.round(dotsForLevel(this.dots.length, this.quality.level) * this.idle.share);
  }

  private draw(timeMs: number, frameMs: number) {
    const frameSteps = this.reduced ? 0 : Math.min(MAX_FRAME_STEPS, frameMs / FRAME_60_MS);
    const elapsedS = (timeMs - this.startMs) / 1000;
    const follow = Math.min(1, .05 * frameSteps);
    this.tilt.x += (this.pointer.tiltX - this.tilt.x) * follow;
    this.tilt.y += (this.pointer.tiltY - this.tilt.y) * follow;
    this.pulse *= .93 ** frameSteps;
    const layout = ringLayout(this.width, this.height, this.pulse, this.text.stage);
    const rotation = ringRotation(this.reduced ? 0 : timeMs, this.tilt.x, this.tilt.y, window.scrollY, layout);
    for (const context of [this.back, this.front]) {
      context.clearRect(0, 0, this.width, this.height);
      context.globalCompositeOperation = 'lighter';
    }
    const skeleton = easeOut((elapsedS - SKELETON_DELAY_S) / SKELETON_FADE_S);
    // In a band the orbit lines and the beam's light keep inside it too (the dots fade out at its edges). The shock
    // waves are not held: they answer a tap or a new block, and pass in under a second.
    this.back.save();
    if (layout.band) {
      this.back.beginPath();
      this.back.rect(0, layout.band.top, this.width, layout.band.bottom - layout.band.top);
      this.back.clip();
    }
    if (skeleton > 0) drawOrbits(this.back, rotation, layout, skeleton);
    drawDots(this.dots, Math.round(this.dotCount() * bandDensity(layout)), {
      layout, rotation, elapsedS, timeMs, frameSteps, pointerX: this.pointer.x, pointerY: this.pointer.y,
      width: this.width, height: this.height, titleBox: this.text.title, clearBoxes: this.text.clear,
    }, { back: this.back, front: this.front, glow: this.glow });
    if (skeleton > 0) drawBeam(this.back, layout, skeleton, timeMs);
    this.back.restore();
    this.waves = drawWaves(this.back, this.waves, timeMs, this.width, this.height);
  }

  private readonly frame = (timeMs: number) => {
    this.frameRequest = requestAnimationFrame(this.frame);
    this.frameIndex += 1;
    if (skipsFrame(this.idle, timeMs, this.frameIndex)) return;
    const frameMs = this.lastMs === 0 ? FRAME_60_MS : timeMs - this.lastMs;
    this.lastMs = timeMs;
    this.idle.share = stepIdleShare(this.idle, timeMs, frameMs);
    if (timeMs - this.textReadMs >= TEXT_READ_MS) {
      this.textReadMs = timeMs;
      this.text.read();
    }
    this.draw(timeMs, frameMs);
    // Idle frames are slow on purpose: they say nothing about the device.
    if (this.idle.share === 1 && !isIdle(this.idle, timeMs)) this.measure(timeMs, frameMs);
  };

  private measure(timeMs: number, frameMs: number) {
    const levelBefore = this.quality.level;
    recordFrame(this.quality, frameMs);
    const stepped = this.quality.level !== levelBefore;
    if (stepped && this.pixelRatio > 1) {
      // The first step down also draws at one device pixel per CSS pixel. Resizing clears the canvas: the frame is
      // drawn again at once, so no blank frame shows (hint 13).
      this.pixelRatio = 1;
      this.resize();
      this.draw(timeMs, 0);
    }
    if (this.quality.stopped) {
      cancelAnimationFrame(this.frameRequest);
      this.frameRequest = 0;
      this.report('stopped');
    } else if (stepped) {
      this.report('running');
    }
  }

  private run() {
    if (this.reduced || this.quality.stopped || this.frameRequest !== 0 || !this.inView || document.hidden) return;
    this.lastMs = 0;
    this.frameRequest = requestAnimationFrame(this.frame);
    this.report('running');
  }

  private pause() {
    if (this.frameRequest !== 0) cancelAnimationFrame(this.frameRequest);
    this.frameRequest = 0;
    if (!this.reduced && !this.quality.stopped) this.report('paused');
  }

  private report(status: string) {
    const { dataset } = this.elements.host;
    dataset.ringState = status;
    dataset.ringDots = String(dotsForLevel(this.dots.length, this.quality.level));
    dataset.ringLevel = String(this.quality.level);
  }

  private active() {
    const now = performance.now();
    if (isIdle(this.idle, now)) restartMeasure(this.quality, RESUME_WARMUP_MS);
    this.idle.lastActiveMs = now;
  }

  private sendWave(point: { x: number; y: number }) {
    this.pulse = 1;
    this.waves.push({ ...point, startMs: performance.now() });
    this.wavesSent += 1;
    this.elements.host.dataset.ringWaves = String(this.wavesSent);
  }

  private readonly onVisibility = () => (document.hidden ? this.pause() : this.run());

  // The system setting changed while the page is open (hint 15): reduced motion stops on the formed ring; without it
  // the ring runs again.
  private readonly onMotionChange = () => {
    this.reduced = this.motion.matches;
    if (this.reduced) {
      this.pause();
      this.startMs = performance.now() - SETTLED_S * 1000;
      this.waves = [];
      this.report('static');
      this.draw(performance.now(), FRAME_60_MS);
    } else {
      this.run();
    }
  };
}

export function startHeroRing(elements: HeroRingElements): HeroRing | null {
  const back = elements.back.getContext('2d');
  const front = elements.front.getContext('2d');
  if (!back || !front) return null;
  const ring = new HeroRingController(elements, back, front);
  ring.start();
  return ring;
}
