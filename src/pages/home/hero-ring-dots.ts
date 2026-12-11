import { bandDensity, easeOut, project, type Particle, type RingLayout, type Rotation } from './hero-ring-draw';

// The dots of the ring, drawn in batches: one path per layer (behind or in front of the title), colour (white or
// orange) and brightness step, so 9,500 dots take 36 fills a frame instead of 9,500.
const BRIGHTNESS_STEPS = 8;
const WHITE = Array.from({ length: BRIGHTNESS_STEPS + 1 },
  (_, step) => `rgba(228,228,224,${(step / BRIGHTNESS_STEPS * .72).toFixed(3)})`);
const ORANGE = Array.from({ length: BRIGHTNESS_STEPS + 1 },
  (_, step) => `rgba(255,160,40,${(step / BRIGHTNESS_STEPS).toFixed(3)})`);
const batches: number[][] = Array.from({ length: 4 * (BRIGHTNESS_STEPS + 1) }, () => []);

// Seconds a dot takes from its scattered start to its place on the ring, and how far it turns on the way.
const ARRIVAL_S = 2;
const SPIRAL_TURN = 1.9;
// How far the pointer pushes dots at its centre, and how quickly a dot follows (per 60 Hz frame).
const PUSH_PX = 60;
const FOLLOW = .14;
// Dots inside the title's box are dimmed to this share so the letters stay readable over them (Y1); dots behind the
// rest of the text (the notice, the readout, the body, the buttons) further still, since that text is small.
const TITLE_DIM = .4;
const TEXT_DIM = .22;
// Dots nearer than this depth, once arrived, are drawn in front of the title.
const FRONT_DEPTH = -.18;
// In a phone's band (12-11): dots fade out over the last this many px inside the band's edges and are not drawn past
// them, so none lies over the text around it; they are drawn larger and brighter, since the ring is smaller there
// than on a wide screen.
const BAND_FADE_PX = 16;
const BAND_SIZE = 1.3;
const BAND_SMALL_SIZE = .85;
const BAND_BRIGHTNESS = 1.35;

export interface TitleBox { left: number; top: number; right: number; bottom: number }

export interface DotScene {
  layout: RingLayout;
  rotation: Rotation;
  elapsedS: number;
  timeMs: number;
  // Elapsed time in 60 Hz frames since the last drawing: motion keeps its speed at any frame rate.
  frameSteps: number;
  pointerX: number;
  pointerY: number;
  width: number;
  height: number;
  titleBox: TitleBox | null;
  // Boxes of text no dot is drawn in front of: a front dot inside one is drawn behind the text instead.
  clearBoxes: readonly TitleBox[];
}

export interface DotTargets {
  back: CanvasRenderingContext2D;
  front: CanvasRenderingContext2D;
  glow: HTMLCanvasElement;
}

export function createGlowSprite(): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = 64;
  sprite.height = 64;
  const context = sprite.getContext('2d');
  if (context) {
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,205,130,1)');
    gradient.addColorStop(.18, 'rgba(255,160,40,.55)');
    gradient.addColorStop(1, 'rgba(247,147,26,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
  }
  return sprite;
}

// Where a dot is this frame: [x, y, depth, perspective, arrival 0..1, pushed 0/1]. Moves the dot along the ring and
// eases its push offset towards the pointer's.
const place = new Float64Array(6);
function placeDot(dot: Particle, scene: DotScene): Float64Array {
  dot.around += dot.speed * scene.frameSteps;
  const ringRadius = 1 + dot.radius * Math.cos(dot.tube);
  const point = project(ringRadius * Math.cos(dot.around), dot.radius * Math.sin(dot.tube),
    ringRadius * Math.sin(dot.around), scene.rotation, scene.layout);
  const arrival = easeOut((scene.elapsedS - dot.delayS) / ARRIVAL_S);
  // In a band the dots fly in from across the band, not from the whole first screen: the flight stays off the text.
  const band = scene.layout.band;
  const startX = dot.startX * scene.width;
  const startY = band ? band.top + dot.startY * (band.bottom - band.top) : dot.startY * scene.height;
  let x = startX + (point[0] - startX) * arrival;
  let y = startY + (point[1] - startY) * arrival;
  if (arrival < 1) {
    const turn = (1 - arrival) ** 2 * SPIRAL_TURN;
    const rx = x - scene.layout.centerX;
    const ry = y - scene.layout.centerY;
    x = scene.layout.centerX + rx * Math.cos(turn) - ry * Math.sin(turn);
    y = scene.layout.centerY + rx * Math.sin(turn) + ry * Math.cos(turn);
  }
  const dx = x - scene.pointerX;
  const dy = y - scene.pointerY;
  const distance = Math.sqrt(dx * dx + dy * dy) || 1;
  const pushed = distance < scene.layout.pushRadius;
  const force = pushed ? (1 - distance / scene.layout.pushRadius) * PUSH_PX : 0;
  const follow = Math.min(1, FOLLOW * scene.frameSteps);
  dot.offsetX += (dx / distance * force - dot.offsetX) * follow;
  dot.offsetY += (dy / distance * force - dot.offsetY) * follow;
  place[0] = x + dot.offsetX;
  place[1] = y + dot.offsetY;
  place[2] = point[2];
  place[3] = point[3];
  place[4] = arrival;
  place[5] = pushed ? 1 : 0;
  return place;
}

// A dot this close to a text box stays out of the front layer too: its glow (up to about 45 px across, centred on the
// dot) and its square (a few px, from its corner) would reach into the box (second review, hint 1).
const FRONT_CLEAR_MARGIN = 24;

function inBox(box: TitleBox | null, x: number, y: number, margin = 0): boolean {
  return box !== null && x >= box.left - margin && x <= box.right + margin && y >= box.top - margin
    && y <= box.bottom + margin;
}

function inAnyBox(boxes: readonly TitleBox[], x: number, y: number, margin = 0): boolean {
  for (const box of boxes) if (inBox(box, x, y, margin)) return true;
  return false;
}

// 1 well inside the band (or with no band), falling to 0 at its edges over BAND_FADE_PX, 0 outside it. A dot's
// square reaches a few px below its point: the bottom edge counts from that much higher.
export function bandShare(band: { top: number; bottom: number } | null, y: number): number {
  if (!band) return 1;
  const inside = Math.min(y - band.top, band.bottom - 4 - y);
  return Math.max(0, Math.min(1, inside / BAND_FADE_PX));
}

export function drawDots(dots: readonly Particle[], count: number, scene: DotScene, targets: DotTargets) {
  for (const batch of batches) batch.length = 0;
  const density = bandDensity(scene.layout);
  const bandSize = BAND_SMALL_SIZE + (BAND_SIZE - BAND_SMALL_SIZE) * density;
  for (let index = 0; index < count; index += 1) {
    const dot = dots[index];
    const placed = placeDot(dot, scene);
    const x = placed[0];
    const y = placed[1];
    const perspective = placed[3];
    const arrival = placed[4];
    const pushed = placed[5] === 1;
    const twinkle = .6 + .4 * Math.sin(scene.timeMs * .0022 + dot.twinkle);
    const band = scene.layout.band;
    const inBand = bandShare(band, y);
    if (inBand === 0) continue;
    let alpha = Math.min(1, Math.max(.12, Math.min(1, (perspective - .62) * 2.7)) * twinkle * (.3 + .7 * arrival)
      * (band ? BAND_BRIGHTNESS : 1)) * inBand;
    const behindText = inAnyBox(scene.clearBoxes, x, y);
    if (behindText) alpha *= TEXT_DIM;
    else if (inBox(scene.titleBox, x, y)) alpha *= TITLE_DIM;
    const size = perspective * (dot.orange ? 2.7 : 1.9) * (pushed ? 1.5 : 1) * (band ? bandSize : 1);
    // In a band a front dot also keeps its glow inside the band.
    const front = placed[2] < FRONT_DEPTH && arrival > .97 && !inAnyBox(scene.clearBoxes, x, y, FRONT_CLEAR_MARGIN)
      && (band === null || (y >= band.top + FRONT_CLEAR_MARGIN && y <= band.bottom - FRONT_CLEAR_MARGIN));
    const batch = ((front ? 2 : 0) + (dot.orange || pushed ? 1 : 0)) * (BRIGHTNESS_STEPS + 1)
      + Math.round(alpha * BRIGHTNESS_STEPS);
    batches[batch].push(x, y, size);
    if (dot.glow && arrival > .6) {
      const glowSize = 30 * perspective * (pushed ? 1.5 : 1);
      const context = front ? targets.front : targets.back;
      // In a band the glow, wider than the dot, fades with its own top and bottom edge.
      const glowShare = band ? Math.min(bandShare(band, y - glowSize / 2), bandShare(band, y + glowSize / 2)) : 1;
      context.globalAlpha = alpha * .9 * glowShare;
      context.drawImage(targets.glow, x - glowSize / 2, y - glowSize / 2, glowSize, glowSize);
      context.globalAlpha = 1;
    }
  }
  batches.forEach((batch, index) => {
    if (batch.length === 0) return;
    const group = Math.floor(index / (BRIGHTNESS_STEPS + 1));
    const context = group > 1 ? targets.front : targets.back;
    context.fillStyle = (group % 2 === 1 ? ORANGE : WHITE)[index % (BRIGHTNESS_STEPS + 1)];
    context.beginPath();
    for (let offset = 0; offset < batch.length; offset += 3) {
      context.rect(batch[offset], batch[offset + 1], batch[offset + 2], batch[offset + 2]);
    }
    context.fill();
  });
}
