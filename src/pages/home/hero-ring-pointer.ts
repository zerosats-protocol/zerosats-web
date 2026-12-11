// The pointer over the first screen. A mouse pushes the dots and tilts the ring; a finger only pushes them (Y7). The
// first screen allows vertical panning and pinch zoom (touch-action: pan-y pinch-zoom), so a vertical swipe still
// scrolls the page and the browser cancels the pointer. A click, or a tap (a touch that moves less than TAP_PX before
// it lifts), sends a shock wave, except on a control, which keeps its own meaning.
const TAP_PX = 10;
const NO_POINTER = -9_999;
const INTERACTIVE = 'a, button, input, select, textarea, label, summary, [role="button"], [tabindex]';

export interface PointerHost {
  element: HTMLElement;
  // True while the ring is still (reduced motion, or stopped on a slow device): no push, no tilt, no wave.
  still(): boolean;
  // Someone moved or clicked: the ring leaves its idle state.
  active(): void;
  wave(point: { x: number; y: number }): void;
  size(): { width: number; height: number };
}

export class HeroPointer {
  x = NO_POINTER;
  y = NO_POINTER;
  tiltX = 0;
  tiltY = 0;
  private touchStart: { x: number; y: number } | null = null;

  constructor(private readonly host: PointerHost) {}

  listen() {
    const { element } = this.host;
    element.addEventListener('pointermove', this.onMove);
    element.addEventListener('pointerleave', this.clear);
    element.addEventListener('pointerdown', this.onDown);
    element.addEventListener('pointerup', this.onUp);
    element.addEventListener('pointercancel', this.onCancel);
  }

  stop() {
    const { element } = this.host;
    element.removeEventListener('pointermove', this.onMove);
    element.removeEventListener('pointerleave', this.clear);
    element.removeEventListener('pointerdown', this.onDown);
    element.removeEventListener('pointerup', this.onUp);
    element.removeEventListener('pointercancel', this.onCancel);
  }

  private localPoint(event: PointerEvent) {
    const box = this.host.element.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private readonly onMove = (event: PointerEvent) => {
    if (this.host.still() || (event.pointerType !== 'mouse' && event.pointerType !== 'touch')) return;
    this.host.active();
    const point = this.localPoint(event);
    this.x = point.x;
    this.y = point.y;
    if (event.pointerType !== 'mouse') return;
    const { width, height } = this.host.size();
    this.tiltX = point.x / width - .5;
    this.tiltY = point.y / height - .5;
  };

  private readonly clear = () => {
    this.x = NO_POINTER;
    this.y = NO_POINTER;
  };

  private readonly onDown = (event: PointerEvent) => {
    this.host.active();
    if (this.host.still()) return;
    if (event.target instanceof Element && event.target.closest(INTERACTIVE)) return;
    if (event.pointerType === 'touch') this.touchStart = this.localPoint(event);
    else this.host.wave(this.localPoint(event));
  };

  private readonly onUp = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') return;
    const point = this.localPoint(event);
    if (this.touchStart && Math.hypot(point.x - this.touchStart.x, point.y - this.touchStart.y) < TAP_PX) {
      this.host.wave(point);
    }
    this.onCancel();
  };

  private readonly onCancel = () => {
    this.touchStart = null;
    this.clear();
  };
}
