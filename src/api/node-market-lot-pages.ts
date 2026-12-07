import { NodeApiError } from './node-client-errors';
import type { NodeApiClient } from './node-client';
import type { MarketLotView, MarketLotsView } from './node-market-types';
import { MAX_LOTS_PER_PAGE } from './node-client-validation';
import type { NodeReadOptions } from './shared-node-gets';

// At most 5,000 lots a node: the node sorts by unit price, so these are the cheapest.
export const MAX_LOT_PAGES = 10;
export const MAX_DISPLAYED_LOTS = MAX_LOT_PAGES * MAX_LOTS_PER_PAGE;
// The ladder refreshes every 15 seconds. With more than 500 lots, pages after the first are read again only after a
// new block, a change in the lot count, or this long: what they hold changes only with a block, apart from the
// mempool flags, which show at most three refreshes late there (Fable seventh review L-2). The BUY check before
// signing never reuses them.
export const LATER_PAGES_MAX_AGE_MS = 45_000;

type LaterPages = { height: number; total: number; readAt: number; lots: MarketLotView[] };
export type LaterPagesCache = Map<string, LaterPages>;
export type LaterPagesReuse = { cache: LaterPagesCache; url: string; now: () => number };
type LotsClient = Pick<NodeApiClient, 'marketLots'>;

// Every buyable lot of one node. Up to 500 lots this is the single read it always was. Every later page must answer
// at the first page's height and total, and the rows must add up to that total with no lot twice; a block or a
// change in between reads all pages once more, and a second change fails this node's read.
export async function readAllMarketLots(client: LotsClient, read: NodeReadOptions, reuse?: LaterPagesReuse)
  : Promise<MarketLotsView> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const first = await client.marketLots({ limit: MAX_LOTS_PER_PAGE }, read);
    if (first.total <= first.lots.length) return first;
    const cached = reuse?.cache.get(reuse.url);
    if (reuse && cached && cached.height === first.height && cached.total === first.total
      && reuse.now() - cached.readAt < LATER_PAGES_MAX_AGE_MS) {
      return { ...first, lots: [...first.lots, ...cached.lots] };
    }
    const later = await readLaterPages(client, read, first);
    if (later === 'changed') continue;
    reuse?.cache.set(reuse.url, { height: first.height, total: first.total, readAt: reuse.now(), lots: later });
    return { ...first, lots: [...first.lots, ...later] };
  }
  throw new NodeApiError('MARKET_LOTS_CHANGED', 'the market changed twice while its pages were read');
}

async function readLaterPages(client: LotsClient, read: NodeReadOptions, first: MarketLotsView)
  : Promise<MarketLotView[] | 'changed'> {
  const wanted = Math.min(first.total, MAX_DISPLAYED_LOTS);
  const lots: MarketLotView[] = [];
  let offset = first.lots.length;
  while (offset < wanted) {
    const page = await client.marketLots({ offset, limit: MAX_LOTS_PER_PAGE }, read);
    if (page.height !== first.height || page.total !== first.total || page.offset !== offset
      || page.lots.length === 0) return 'changed';
    lots.push(...page.lots);
    offset += page.lots.length;
  }
  const keys = new Set([...first.lots, ...lots].map((lot) => `${lot.listingTxid}:${lot.lotIndex}`));
  return keys.size === first.lots.length + lots.length ? lots.slice(0, wanted - first.lots.length) : 'changed';
}
