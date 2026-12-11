// The drawing of the home ring: dots on a torus seen in perspective, that spiral in from scattered places when the page
// opens, part behind the title (back canvas) and part in front of it (front canvas); three faint orbit lines; the
// slash of the zero as a glowing beam; shock waves. Geometry and timings follow the approved prototype (12-10).
export interface Particle {
  // Angles on the torus (around the ring, around the tube) and the distance from the tube's centre line.
  around: number;
  tube: number;
  radius: number;
  orange: boolean;
  glow: boolean;
  // Radians per 60 Hz frame around the ring.
  speed: number;
  twinkle: number;
  // Where the dot starts, in fractions of the canvas, and when it starts to move in, in seconds.
  startX: number;
  startY: number;
  delayS: number;
  offsetX: number;
  offsetY: number;
}

const STRAY_SHARE = .06;
const ORANGE_SHARE = .17;
const GLOW_SHARE = .012;

export function createParticles(count: number, random: () => number = Math.random): Particle[] {
  return Array.from({ length: count }, () => {
    const stray = random() < STRAY_SHARE;
    return {
      around: random() * Math.PI * 2,
      tube: random() * Math.PI * 2,
      radius: stray ? .26 + random() * .28 : .2 + (random() - .5) * .065,
      orange: random() < ORANGE_SHARE,
      glow: random() < GLOW_SHARE,
      speed: random() * .0014 + .0003,
      twinkle: random() * Math.PI * 2,
      startX: random() * 1.4 - .2,
      startY: random() * 1.4 - .2,
      delayS: random(),
      offsetX: 0,
      offsetY: 0,
    };
  });
}

export function easeOut(progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress));
  return 1 - (1 - clamped) ** 4;
}

export interface RingLayout {
  centerX: number;
  centerY: number;
  scale: number;
  pushRadius: number;
  // On a phone, the band the ring keeps to (its own area above the text): dots fade out towards its edges, nothing
  // of the ring is drawn past them, and the ring lies flatter so it fills the band's width. Null on a wide screen,
  // where the ring stands beside the title.
  band: { top: number; bottom: number } | null;
  // The ring's tilt towards the viewer (radians about the horizontal axis) and the slant of the beam.
  tilt: number;
  beamAngle: number;
}

// The box of the ring's own area, relative to the first screen.
export interface StageBox { left: number; top: number; right: number; bottom: number }

const NARROW = 900;
const WIDE_TILT = 1.3;
const WIDE_BEAM_ANGLE = -.8;
// On a phone the ring is seen more from the side: an ellipse about two thirds as tall as it is wide (sin .75 = .68),
// which fills a short band across the screen better than a circle that would have to be small to fit (12-11).
export const BAND_TILT = .75;
// How far the pointer tilts a band ring (per unit of the pointer's offset, which runs from -.5 to .5): less than a
// wide ring (.35), so it stays the shape its band was fitted to.
const BAND_POINTER_TILT = .15;
const BAND_BEAM_ANGLE = -.42;
// The band ring's height in ring units, over a full turn and any pointer or scroll tilt: the tube (.2 ± .03) around
// radius 1, its far side .81 above the centre and its near side, enlarged by perspective, 1.25 below; a little more,
// so the ring's edge reaches only partly into the fade at the band's edges. The ring is raised by its offset so it
// stands in the middle of the band.
const BAND_RING_HEIGHT = 2.15;
const BAND_RING_OFFSET = .22;
// The widest a band ring gets, as a share of the screen width (its edge reaches about 1.33 times this per side).
const BAND_WIDTH_SHARE = .36;
// A band ring this size (px per ring unit) or larger draws every dot at full band size; a smaller one, on a short
// screen, draws fewer and smaller dots in proportion, so it does not blur into one bright patch.
export const BAND_FULL_SCALE = 100;
export function bandDensity(layout: Pick<RingLayout, 'band' | 'scale'>): number {
  return layout.band ? Math.min(1, layout.scale / BAND_FULL_SCALE) : 1;
}
// Under this height the band is too short to hold a ring: the ring falls back to the old narrow place.
const MIN_BAND = 64;

// The ring sits right of the title on wide screens, in its own band above the text on narrow ones (a band read from
// the page: the stage, when the style sheet makes it a band; without one, above the title); a click swells it for a
// moment.
export function ringLayout(width: number, height: number, pulse: number, stage: StageBox | null = null): RingLayout {
  const swell = 1 + pulse * .1;
  // The style sheet decides where the stage is: a band is a stage shorter than the first screen.
  const bandHeight = stage ? stage.bottom - stage.top : 0;
  if (stage && bandHeight < height - 2 && bandHeight >= MIN_BAND) {
    const scale = Math.min(width * BAND_WIDTH_SHARE, bandHeight / BAND_RING_HEIGHT);
    return {
      centerX: width / 2,
      centerY: stage.top + bandHeight / 2 - BAND_RING_OFFSET * scale,
      scale: scale * swell,
      pushRadius: 90,
      band: { top: stage.top, bottom: stage.bottom },
      tilt: BAND_TILT,
      beamAngle: BAND_BEAM_ANGLE,
    };
  }
  const narrow = width < NARROW;
  const scale = (narrow ? width * .4 : Math.min(height * .37, width * .26)) * swell;
  return {
    centerX: width * (narrow ? .5 : .67),
    centerY: height * (narrow ? .33 : .46),
    scale,
    pushRadius: narrow ? 90 : 150,
    band: null,
    tilt: WIDE_TILT,
    beamAngle: WIDE_BEAM_ANGLE,
  };
}

export interface Rotation {
  cosY: number; sinY: number; cosX: number; sinX: number; cosZ: number; sinZ: number;
}

// Turning slowly about the vertical axis; the pointer tilts it, and scrolling tips it back. A band ring turns faster:
// on a phone it is smaller, and the motion is what says it is alive (12-11).
export const BAND_SPIN = 2.2;
export function ringRotation(timeMs: number, tiltX: number, tiltY: number, scrollY: number,
  layout: Pick<RingLayout, 'tilt' | 'band'> = { tilt: WIDE_TILT, band: null }): Rotation {
  const aroundY = timeMs * .00013 * (layout.band ? BAND_SPIN : 1) + tiltX * .7;
  const aroundX = layout.tilt + tiltY * (layout.band ? BAND_POINTER_TILT : .35) - scrollY * .0009;
  const aroundZ = layout.band ? -.12 : -.3;
  return { cosY: Math.cos(aroundY), sinY: Math.sin(aroundY), cosX: Math.cos(aroundX), sinX: Math.sin(aroundX),
    cosZ: Math.cos(aroundZ), sinZ: Math.sin(aroundZ) };
}

const CAMERA_DISTANCE = 3.2;

// A point of the torus on the canvas: x, y, its depth (negative = towards the viewer) and the perspective factor,
// written into one shared array: thousands of dots are projected every frame, and new arrays would keep the
// garbage collector busy.
const projected = new Float64Array(4);
export function project(x0: number, y0: number, z0: number, rotation: Rotation, layout: RingLayout): Float64Array {
  const x1 = x0 * rotation.cosY + z0 * rotation.sinY;
  const z1 = -x0 * rotation.sinY + z0 * rotation.cosY;
  const y2 = y0 * rotation.cosX - z1 * rotation.sinX;
  const z2 = y0 * rotation.sinX + z1 * rotation.cosX;
  const perspective = CAMERA_DISTANCE / (CAMERA_DISTANCE + z2);
  projected[0] = layout.centerX + (x1 * rotation.cosZ - y2 * rotation.sinZ) * layout.scale * perspective;
  projected[1] = layout.centerY + (x1 * rotation.sinZ + y2 * rotation.cosZ) * layout.scale * perspective;
  projected[2] = z2;
  projected[3] = perspective;
  return projected;
}

// Three faint circles that give the ring a skeleton once the dots have arrived.
export function drawOrbits(context: CanvasRenderingContext2D, rotation: Rotation, layout: RingLayout,
  strength: number) {
  context.lineWidth = 1;
  for (const [radius, alpha] of [[.8, .05], [1, .09], [1.2, .05]]) {
    context.strokeStyle = `rgba(228,228,224,${alpha * strength})`;
    context.beginPath();
    for (let step = 0; step <= 120; step += 1) {
      const angle = step / 120 * Math.PI * 2;
      const [x, y] = project(radius * Math.cos(angle), 0, radius * Math.sin(angle), rotation, layout);
      if (step === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.stroke();
  }
}

// The slash of the zero: a beam fading out at both ends, with a light running along it. In a band it ends inside the
// band.
export function drawBeam(context: CanvasRenderingContext2D, layout: RingLayout, strength: number, timeMs: number) {
  const angle = layout.beamAngle;
  const reach = layout.band
    ? Math.min(layout.scale * 1.7, (layout.band.bottom - layout.band.top) / 2 / Math.abs(Math.sin(angle)))
    : layout.scale * 1.7;
  const length = reach * strength;
  const dx = Math.cos(angle) * length;
  const dy = Math.sin(angle) * length;
  const [x1, y1, x2, y2] = [layout.centerX - dx, layout.centerY - dy, layout.centerX + dx, layout.centerY + dy];
  const line = context.createLinearGradient(x1, y1, x2, y2);
  line.addColorStop(0, 'rgba(240,236,224,0)');
  line.addColorStop(.18, `rgba(240,236,224,${.9 * strength})`);
  line.addColorStop(.82, `rgba(240,236,224,${.9 * strength})`);
  line.addColorStop(1, 'rgba(240,236,224,0)');
  context.save();
  context.shadowColor = 'rgba(247,147,26,.95)';
  context.shadowBlur = 26;
  context.strokeStyle = line;
  context.lineWidth = 1.8;
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.stroke();
  const along = .12 + .76 * (.5 + .5 * Math.sin(timeMs * .0007));
  const [bx, by] = [x1 + (x2 - x1) * along, y1 + (y2 - y1) * along];
  const light = context.createRadialGradient(bx, by, 0, bx, by, 60);
  light.addColorStop(0, 'rgba(255,200,110,.95)');
  light.addColorStop(.2, 'rgba(247,147,26,.5)');
  light.addColorStop(1, 'rgba(247,147,26,0)');
  context.shadowBlur = 0;
  context.fillStyle = light;
  context.fillRect(bx - 60, by - 60, 120, 120);
  context.restore();
}

export interface ShockWave { x: number; y: number; startMs: number }
const WAVE_MS = 900;

// Draws the waves still running and returns them; finished ones are dropped.
export function drawWaves(context: CanvasRenderingContext2D, waves: ShockWave[], timeMs: number, width: number,
  height: number): ShockWave[] {
  const running = waves.filter((wave) => timeMs - wave.startMs <= WAVE_MS);
  for (const wave of running) {
    const age = Math.max(0, (timeMs - wave.startMs) / WAVE_MS);
    context.strokeStyle = `rgba(255,170,60,${.7 * (1 - age)})`;
    context.lineWidth = 2 * (1 - age) + .5;
    context.beginPath();
    context.arc(wave.x, wave.y, 20 + easeOut(age) * Math.max(width, height) * .45, 0, Math.PI * 2);
    context.stroke();
  }
  return running;
}

const GRAIN_TILE = 128;

// The film grain over the first screen, drawn once per size from random pixels (no image file, no data: URL).
export function drawGrain(canvas: HTMLCanvasElement, width: number, height: number,
  random: () => number = Math.random) {
  const context = canvas.getContext('2d');
  if (!context) return;
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const tile = document.createElement('canvas');
  tile.width = GRAIN_TILE;
  tile.height = GRAIN_TILE;
  const tileContext = tile.getContext('2d');
  if (!tileContext) return;
  const pixels = tileContext.createImageData(GRAIN_TILE, GRAIN_TILE);
  for (let index = 0; index < pixels.data.length; index += 4) {
    const shade = Math.floor(random() * 256);
    pixels.data.set([shade, shade, shade, 255], index);
  }
  tileContext.putImageData(pixels, 0, 0);
  const pattern = context.createPattern(tile, 'repeat');
  if (!pattern) return;
  context.fillStyle = pattern;
  context.fillRect(0, 0, canvas.width, canvas.height);
}
