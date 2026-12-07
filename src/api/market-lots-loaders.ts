// The market lot reads and their checks are loaded on first use, outside the first page load (entry budget, CTO
// 2026-11-30). One loader each, shared by the reads and the prefetch, so the build lists each chunk's files once.
// Fetching them once the page is idle means the trade page's first lot read does not wait for them: measured on
// 11-30, with each site file 150 ms away, that read went out about 170 ms later than with the code in the entry.
// Node builds only. A prefetch that fails changes nothing: the first read loads them again (node-client-errors.ts).
import { isNodeDataSource } from './node-data-source';
import { loadLotChecks } from './node-client-validation';

const IDLE_FALLBACK_MS = 2_000;

export const loadMarketLots = () => import('./node-market-lots');

export function prefetchMarketLotChunks(): void {
  if (!isNodeDataSource) return;
  const prefetch = () => {
    // A failure is not reported here: the read that needs the code says so (SITE_MODULE_UNAVAILABLE).
    void Promise.all([loadMarketLots(), loadLotChecks()]).catch(() => undefined);
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(prefetch);
  else setTimeout(prefetch, IDLE_FALLBACK_MS);
}
