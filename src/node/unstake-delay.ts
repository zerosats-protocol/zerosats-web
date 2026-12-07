import { useEffect, useState } from 'preact/hooks';
import type { Locale } from '../i18n';
import { loadWalletBrowser } from '../wallet/wallet-browser-loader';

const MINUTES_PER_BLOCK = 10;
const MINUTES_PER_DAY = 24 * 60;

export type UnstakeDelayCopy = { blocks: string; days: string };

// The unstake delay in blocks and its rough length in days at ten minutes per block, for the node page copy.
export function unstakeDelayCopy(delayBlocks: number, locale: Locale): UnstakeDelayCopy {
  return {
    blocks: delayBlocks.toLocaleString(locale),
    days: Math.round(delayBlocks * MINUTES_PER_BLOCK / MINUTES_PER_DAY).toLocaleString(locale),
  };
}

// Validator b6536ba41 exports this only from wallet-browser; wait for idle time or the unstake panel to open.
export function useUnstakeDelay(locale: Locale, unstakeDetailsOpen: boolean): UnstakeDelayCopy | null {
  const [delayBlocks, setDelayBlocks] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    let idleHandle: number | null = null;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    const loadDelay = () => {
      void loadWalletBrowser()
        .then(({ UNSTAKE_DELAY_BLOCKS }) => { if (active) setDelayBlocks(UNSTAKE_DELAY_BLOCKS); })
        .catch(() => { if (active) setDelayBlocks(null); });
    };
    if (unstakeDetailsOpen) {
      loadDelay();
    } else if (typeof requestIdleCallback === 'function') {
      idleHandle = requestIdleCallback(loadDelay);
    } else {
      timeoutHandle = setTimeout(loadDelay, 2000);
    }
    return () => {
      active = false;
      if (idleHandle !== null) cancelIdleCallback(idleHandle);
      if (timeoutHandle !== null) clearTimeout(timeoutHandle);
    };
  }, [unstakeDetailsOpen]);
  return delayBlocks === null ? null : unstakeDelayCopy(delayBlocks, locale);
}
