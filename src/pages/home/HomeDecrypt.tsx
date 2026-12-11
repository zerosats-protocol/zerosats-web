import { Fragment } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Translator } from '../page-types';
import {
  decryptValues, noiseLength, noiseText, splitDecryptSentence, type DecryptField, type DecryptPart,
} from './home-decrypt';
import { KeepTail } from './KeepTail';

// How often the noise flickers while the sentence is closed and in view, and how long the one automatic
// demonstration stays open when the section first comes into view (Y5: once, never on a loop).
const NOISE_MS = 110;
const DEMO_OPEN_MS = 2_400;
const DEMO_VISIBLE_SHARE = .6;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const leadingSpace = (text: string) => (/^\s/.test(text) ? ' ' : '');
const trailingSpace = (text: string) => (/\s$/.test(text) && text.trim() !== '' ? ' ' : '');

type SentenceProps = {
  parts: DecryptPart[];
  values: Record<DecryptField, string>;
  open: boolean;
  noise: Record<DecryptField, string>;
  noiseRefs?: { current: HTMLSpanElement[] };
};

function DecryptSentence({ parts, values, open, noise, noiseRefs }: SentenceProps) {
  // Spaces around a word stay outside its span: they are where the sentence may wrap.
  return <>{parts.map((part, index) => part.kind === 'text'
    ? <Fragment key={index}>
      {leadingSpace(part.text)}
      <span class="home-decrypt-muted home-decrypt-word">{part.text.trim()}</span>
      {trailingSpace(part.text)}
    </Fragment>
    // A new element when it opens or closes: the flicker writes the noise straight into the element it replaces. Only
    // a closed field is handed to the flicker, and the flicker skips any field that is open (L1: the old timer could
    // still tick between the opening and its own clean-up).
    : <span key={`${index}-${open}`} class={`home-decrypt-field${open ? ' is-clear' : ''}`}
      ref={(element) => { if (element && noiseRefs && !open) noiseRefs.current[index] = element; }}>
      {open ? values[part.field] : noise[part.field]}
    </span>)}</>;
}

// While closed, in view and the page is shown, about half the hidden fields get new noise on each tick.
function useFlicker(section: { current: HTMLElement | null }, spans: { current: HTMLSpanElement[] }, active: boolean) {
  useEffect(() => {
    if (!active || !section.current) return;
    let timer = 0;
    let inView = false;
    const tick = () => {
      for (const span of spans.current) {
        if (!span?.isConnected || span.classList.contains('is-clear') || Math.random() >= .5) continue;
        span.textContent = noiseText(span.textContent?.length ?? 0);
      }
    };
    const update = () => {
      window.clearInterval(timer);
      timer = inView && !document.hidden ? window.setInterval(tick, NOISE_MS) : 0;
    };
    const visibility = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      update();
    });
    visibility.observe(section.current);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      visibility.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, [active]);
}

// The first time the section is mostly in view, it opens once by itself and closes again, unless the visitor has
// already held the button.
function useDemoOnce(section: { current: HTMLElement | null }, touched: { current: boolean },
  setOpen: (open: boolean) => void, enabled: boolean) {
  useEffect(() => {
    if (!enabled || !section.current) return;
    let timer = 0;
    const visibility = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || touched.current) return;
      visibility.disconnect();
      setOpen(true);
      timer = window.setTimeout(() => { if (!touched.current) setOpen(false); }, DEMO_OPEN_MS);
    }, { threshold: DEMO_VISIBLE_SHARE });
    visibility.observe(section.current);
    return () => {
      window.clearTimeout(timer);
      visibility.disconnect();
    };
  }, [enabled]);
}

const isHoldKey = (event: KeyboardEvent) => event.key === ' ' || event.key === 'Enter';
// A click this soon after Space or Enter is the key's own click, already handled as a hold.
const KEY_CLICK_MS = 500;

// Open while the main mouse button, a finger, Space or Enter is held down; closed when it lets go, leaves or the
// button loses focus. A click with no pointer behind it (a screen reader activating the button, which cannot hold)
// opens or closes it instead (L11).
function holdHandlers(hold: (open: boolean) => void, toggle: () => void, touched: { current: boolean },
  setOpen: (open: boolean) => void) {
  let lastKeyMs = -Infinity;
  const release = () => {
    if (touched.current) setOpen(false);
  };
  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.button !== 0) return;
      event.preventDefault();
      hold(true);
    },
    onClick: (event: MouseEvent) => {
      if (event.detail === 0 && performance.now() - lastKeyMs > KEY_CLICK_MS) toggle();
    },
    onPointerUp: () => hold(false),
    onPointerCancel: () => hold(false),
    onPointerLeave: release,
    onBlur: release,
    onKeyDown: (event: KeyboardEvent) => {
      if (!isHoldKey(event)) return;
      lastKeyMs = performance.now();
      if (!event.repeat) hold(true);
    },
    onKeyUp: (event: KeyboardEvent) => {
      if (!isHoldKey(event)) return;
      lastKeyMs = performance.now();
      hold(false);
    },
  };
}

export function HomeDecrypt({ locale, t }: { locale: string; t: Translator }) {
  const reduced = useMemo(prefersReducedMotion, []);
  const parts = useMemo(() => splitDecryptSentence(t('home.decryptSentence')), [t]);
  const values = useMemo(() => decryptValues(locale, t('home.decryptYou')), [locale, t]);
  const noise = useMemo(() => ({
    sender: noiseText(noiseLength(values.sender)),
    amount: noiseText(noiseLength(values.amount)),
    recipient: noiseText(noiseLength(values.recipient)),
  }), [values]);
  const [open, setOpen] = useState(false);
  const openRef = useRef(open);
  openRef.current = open;
  const section = useRef<HTMLElement>(null);
  const spans = useRef<HTMLSpanElement[]>([]);
  const touched = useRef(false);
  useFlicker(section, spans, !reduced && !open);
  useDemoOnce(section, touched, setOpen, !reduced);
  // The note is announced only once the visitor has used the button, not for the automatic demonstration (L11).
  const [announce, setAnnounce] = useState(false);
  const hold = (next: boolean) => {
    touched.current = true;
    setAnnounce(true);
    setOpen(next);
  };
  const handlers = useMemo(() => holdHandlers(hold, () => hold(!openRef.current), touched, setOpen), []);
  const lines = (sentenceOpen: boolean, refs?: { current: HTMLSpanElement[] }) => <p class="home-decrypt-big"
    aria-hidden="true">
    <DecryptSentence parts={parts} values={values} open={sentenceOpen} noise={noise} noiseRefs={refs} />
    <br />{t('home.decryptValid')} <span class="home-decrypt-muted">
      <KeepTail text={t('home.decryptChecked')} locale={locale} /></span>
  </p>;

  return <section class={`home-decrypt home-pad${open ? ' is-open' : ''}${reduced ? ' is-static' : ''}`}
    ref={section} aria-labelledby="home-decrypt-tag">
    <p class="home-tag" id="home-decrypt-tag">{reduced ? t('home.decryptIllustration')
      : `${t('home.decryptChain')} · ${t('home.decryptIllustration')}`}</p>
    <p class="visually-hidden">{t('home.decryptScreenReader')}</p>
    {reduced ? <div class="home-decrypt-compare">
      <div><p class="home-decrypt-side">{t('home.decryptChain')}</p>{lines(false)}</div>
      <div><p class="home-decrypt-side">{t('home.decryptWallet')}</p>{lines(true)}</div>
    </div> : lines(open, spans)}
    {!reduced && <div class="home-decrypt-foot">
      <button type="button" class="button home-decrypt-hold" aria-pressed={open} {...handlers}
        onFocus={() => setAnnounce(true)}>
        {open ? t('home.decryptOpen') : t('home.decryptHold')}
      </button>
      <p class="home-decrypt-note" aria-live={announce ? 'polite' : 'off'}>
        {open ? t('home.decryptNoteOpen') : t('home.decryptNoteClosed')}
      </p>
    </div>}
  </section>;
}
