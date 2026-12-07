import { useEffect, useRef, useState } from 'preact/hooks';
import { splitTextTail } from '../text/line-tail';

export function LineTailText({ text, locale }: { text: string; locale: string }) {
  const elementRef = useRef<HTMLSpanElement>(null);
  const [wrappedText, setWrappedText] = useState<string | null>(null);
  const isWrapped = wrappedText === text;
  const segments = isWrapped ? splitTextTail(text, locale) : null;

  useEffect(() => {
    setWrappedText(null);
    const element = elementRef.current;
    if (!element) return;
    let active = true;
    const measure = () => {
      if (active && countTextLines(element) > 6) setWrappedText(text);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element.parentElement ?? element);
    measure();
    void document.fonts.ready.then(measure);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [text, locale]);

  return <span ref={elementRef}>
    {segments
      ? <>{segments.before}<span class="line-tail">{segments.tail}</span></>
      : text}
  </span>;
}

function countTextLines(element: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  const tops: number[] = [];
  for (const rect of range.getClientRects()) {
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (!tops.some((top) => Math.abs(top - rect.top) <= 2)) tops.push(rect.top);
  }
  return tops.length;
}
