import { useEffect, useRef, useState } from 'preact/hooks';

type MarketActionTab = 'buy' | 'list' | 'mine';

export function useMarketPanelFocus(tab: MarketActionTab): () => void {
  const focusRequested = useRef(false);
  const [requestCount, setRequestCount] = useState(0);

  useEffect(() => {
    if (!focusRequested.current || tab === 'mine') return;
    focusRequested.current = false;
    const panel = document.querySelector<HTMLElement>(`.market-action-panel-${tab}`);
    if (!panel) return;
    panel.querySelector<HTMLElement>('h2')?.focus();
    panel.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
  }, [tab, requestCount]);

  return () => {
    focusRequested.current = true;
    setRequestCount((count) => count + 1);
  };
}
