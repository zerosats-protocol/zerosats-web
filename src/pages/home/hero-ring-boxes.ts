import type { TitleBox } from './hero-ring-dots';

// The boxes of the text over the ring, relative to the first screen. The title keeps dots in front of it, dimmed
// (Y1); the rest of the text has no dot in front of it, only behind (screenshots of 12-10: on a phone the front dots
// broke up the readout, the body and the notice). Read again whenever any of the text changes size without the first
// screen changing (a font arriving, a language or stage switch; L9) and once the fonts are ready. The block holding
// the text is watched too, so text that appears later (the market's label) or moves when the readout fills in is
// read again even on a still ring (second review, hint 2); each read starts watching any new text element.
const CLEAR_OF_FRONT_DOTS = '.docs-testnet-notice, .home-hero-eyebrow, .home-readout, .home-hero-copy, '
  + '.home-hero-actions';

function boxIn(hostBox: DOMRect, element: Element): TitleBox {
  const box = element.getBoundingClientRect();
  return { left: box.left - hostBox.left, top: box.top - hostBox.top, right: box.right - hostBox.left,
    bottom: box.bottom - hostBox.top };
}

export class HeroTextBoxes {
  title: TitleBox | null = null;
  // The ring's own area (HomeHero's stage): on a phone the band the ring keeps to (12-11).
  stage: TitleBox | null = null;
  clear: TitleBox[] = [];
  private readonly sizes: ResizeObserver;
  private connected = true;

  // changed: called after every read, so a still ring can be drawn again.
  constructor(private readonly host: HTMLElement, private readonly titleElement: HTMLElement | null,
    private readonly changed: () => void) {
    this.sizes = new ResizeObserver(this.read);
  }

  observe() {
    const block = this.titleElement?.closest('.home-hero-main');
    for (const element of [...(this.titleElement ? [this.titleElement] : []), ...(block ? [block] : [])]) {
      this.sizes.observe(element);
    }
    for (const element of this.clearElements()) this.sizes.observe(element);
    void document.fonts?.ready.then(this.read);
  }

  disconnect() {
    this.connected = false;
    this.sizes.disconnect();
  }

  readonly read = () => {
    if (!this.connected) return;
    const hostBox = this.host.getBoundingClientRect();
    this.title = this.titleElement ? boxIn(hostBox, this.titleElement) : null;
    const clear = this.clearElements();
    for (const element of clear) this.sizes.observe(element);
    this.clear = clear.map((element) => boxIn(hostBox, element));
    const stage = this.host.querySelector('[data-hero-stage]');
    if (stage) this.sizes.observe(stage);
    this.stage = stage ? boxIn(hostBox, stage) : null;
    this.changed();
  };

  private clearElements(): Element[] {
    return [...this.host.querySelectorAll(CLEAR_OF_FRONT_DOTS)];
  }
}
