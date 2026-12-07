// The market lots read from the agreeing nodes (ladder and transactions). Its own module, loaded on first use, so the
// first page load does not carry it (entry budget, CTO 2026-11-30).
import { NodeApiError } from './node-client';
import { SITE_MODULE_UNAVAILABLE } from './node-client-errors';
import type { MarketLotsView } from './node-client';
import { getAgreeingNodesForDisplay, getAgreeingNodesForWallet } from './node-data-source';
import type { CheckedNode } from './node-pool';
import type { ApiMarketLadder, ApiMarketLot } from './types';
import type { NodeReadOptions } from './shared-node-gets';
import { readAllMarketLots } from './node-market-lot-pages';
import type { LaterPagesCache } from './node-market-lot-pages';
import { checkLotsDigests } from './node-market-lots-digest';

// A node's lots with the height it reported in the agreement check this read used (checkedHeight).
type CheckedLotsView = MarketLotsView & { checkedHeight?: number };

// For a transaction (CANCEL, the BUY lot recheck): from every agreeing node of the full check.
export async function getNodeMarketLots(): Promise<ApiMarketLot[]> {
  // N7 (Fable re-review 2026-11-25): a read joined to one that fails in transport is asked once more.
  return (await readAgreeingMarketLots((await getAgreeingNodesForWallet()).nodes, { fullCheck: true })).lots;
}

// Pages after the first, kept per node for the ladder's 15-second refresh (node-market-lot-pages.ts).
const displayLaterPages: LaterPagesCache = new Map();

// For the ladder: from the display check, which does not wait for a slow node (node-data-source.ts).
export async function getNodeMarketLotsForDisplay(): Promise<ApiMarketLadder> {
  return readAgreeingMarketLots((await getAgreeingNodesForDisplay()).nodes, {}, displayLaterPages);
}

async function readAgreeingMarketLots(nodes: readonly CheckedNode[], read: NodeReadOptions = {},
  cache?: LaterPagesCache): Promise<ApiMarketLadder> {
  const results = await Promise.allSettled(nodes.map(async (node): Promise<CheckedLotsView> => ({
    ...await readAllMarketLots(node.client, read,
    cache && { cache, url: node.url, now: Date.now }), checkedHeight: node.height })));
  const views = results.filter((result): result is PromiseFulfilledResult<CheckedLotsView> => (
    result.status === 'fulfilled'
  )).map((result) => result.value);
  if (views.length === 0) {
    // The lot checks failed to load: no node is at fault, so say that rather than that the nodes did not answer.
    const siteModule = results.find((result) => result.status === 'rejected' && result.reason instanceof NodeApiError
      && result.reason.code === SITE_MODULE_UNAVAILABLE);
    if (siteModule?.status === 'rejected') throw siteModule.reason;
  }
  const checked = await checkLotsDigests(views);
  if (checked.dropped > 0) warnListedHeightsOnce(`${checked.dropped} node(s) sent lots that do not match their digest`);
  if (checked.views.length === 0) {
    throw new NodeApiError('MARKET_LOTS_UNAVAILABLE', 'no agreeing node returned market lots');
  }
  return { lots: projectAgreeingMarketLots(checked.views, checked.disagreement),
    capped: holdsMoreLotsThanRead(checked.views) };
}

// The node furthest ahead, whose lots are shown, holds more than were read from it (MAX_DISPLAYED_LOTS).
export function holdsMoreLotsThanRead(views: readonly MarketLotsView[]): boolean {
  const latest = views.reduce((best, view) => (view.height > best.height ? view : best));
  return latest.total > latest.lots.length;
}

// disagreement: why the nodes' lot digests disagree (node-market-lots-digest.ts); then no lot keeps a listing height.
export function projectAgreeingMarketLots(views: readonly CheckedLotsView[], disagreement: string | null = null):
  ApiMarketLot[] {
  // Mempool observations are not consensus state: take the union only across nodes with an agreed chain digest.
  const spendingTxids = new Map<string, string>();
  for (const view of views) {
    for (const lot of view.lots) {
      if (lot.anchorSpentInMempool === true && lot.anchorSpendingTxid) {
        spendingTxids.set(`${lot.listingTxid}:${lot.lotIndex}`, lot.anchorSpendingTxid);
      }
    }
  }
  // Lot states come from the node furthest ahead, so one a block behind cannot show filled lots as open.
  const latest = views.reduce((best, view) => (view.height > best.height ? view : best));
  const listedHeights = agreedListedHeights(views, disagreement);
  return latest.lots.map((lot) => {
    const spendingTxid = spendingTxids.get(`${lot.listingTxid}:${lot.lotIndex}`);
    return {
      listingId: lot.listingTxid,
      lotIndex: lot.lotIndex,
      valueAtomic: lot.valueAtomic,
      priceSats: lot.priceSats,
      unitPriceSats: lot.unitPriceSats,
      status: lot.status,
      assignedStakeTxid: lot.assignedStakeTxid,
      // Oldest first goes by the LIST's confirmation height, then listing txid and lot index (compareLotsByAge); a
      // height the nodes do not all give stays null, which keeps the listing-txid order.
      height: listedHeights.get(`${lot.listingTxid}:${lot.lotIndex}`) ?? null,
      txIndex: null,
      ...(spendingTxid ? { anchorSpentInMempool: true, anchorSpendingTxid: spendingTxid }
        : lot.anchorSpentInMempool === false
          ? { anchorSpentInMempool: false, anchorSpendingTxid: lot.anchorSpendingTxid }
          : {}),
    };
  });
}

// A lot's listedHeight orders it only when the agreeing nodes back it (Fable eighth review M-1, ninth review M-1'):
// - Every node that lists the lot gives the same height, and every node whose view has reached that height lists it.
//   A height that is null sorts as the newest, so one node giving another height, or leaving a lot out, would push
//   that seller's lot to the back. Either one makes the whole list fall back to the listing-txid order (no height
//   for any lot), with a warning: nobody's lot moves on one node's word.
// - A node behind the lot's height cannot hold it yet, and a node whose list was capped may not have sent it: that
//   lot alone keeps no height (it is among the newest anyway). An older node sends no height: the lot keeps none.
// - Fable tenth review L-1: nodes at the same height that hold different numbers of lots make the whole list fall
//   back. L-2: a lot list more than a block below the height its node reported in the agreement check is not behind;
//   only a node that is really behind is excused for leaving a lot out.
// - Fable thirteenth review L-1: a capped list is excused for leaving lots out only when every node's list is capped.
//   One node saying its list was cut short while another sent all of its lots makes the whole list fall back, so a
//   node cannot claim a cut to hide a lot.
const MAX_WARNED_DISAGREEMENTS = 64;
const warnedListedHeights = new Set<string>();

function warnListedHeightsOnce(reason: string): void {
  if (warnedListedHeights.has(reason)) return;
  // L-a: a node that keeps changing its answers cannot grow this set without bound.
  if (warnedListedHeights.size >= MAX_WARNED_DISAGREEMENTS) warnedListedHeights.clear();
  warnedListedHeights.add(reason);
  console.warn(`nodes disagree on listing heights, so lots keep the listing txid order: ${reason}`);
}

// L-2: one block of margin, for a block that arrived between the agreement check and the lot read.
const CHECKED_HEIGHT_MARGIN = 1;

function reachedHeight(view: CheckedLotsView): number {
  const checked = view.checkedHeight;
  return checked !== undefined && view.height < checked - CHECKED_HEIGHT_MARGIN ? checked : view.height;
}

// L-1: two nodes at the same height hold the same lots, so they report the same total.
function differentTotals(views: readonly MarketLotsView[]): string | null {
  for (const view of views) {
    const totals = views.filter((other) => other.height === view.height).map((other) => other.total);
    if (new Set(totals).size > 1) return `nodes at ${view.height} hold ${totals.sort((a, b) => a - b).join(', ')} lots`;
  }
  return null;
}

// Thirteenth review L-1: some lists cut short (total above the lots sent) and some not.
function oneSidedCap(views: readonly MarketLotsView[]): string | null {
  const capped = views.find((view) => view.total > view.lots.length);
  if (!capped || views.every((view) => view.total > view.lots.length)) return null;
  const sent = `sent ${capped.lots.length} of ${capped.total} lots`;
  return `a node at ${capped.height} ${sent} while another sent all of its lots`;
}

function agreedListedHeights(views: readonly CheckedLotsView[], disagreement: string | null): Map<string, number> {
  const reason = disagreement ?? differentTotals(views) ?? oneSidedCap(views);
  if (reason) {
    warnListedHeightsOnce(reason);
    return new Map();
  }
  const listed = views.map((view) => new Map(view.lots.map((lot) => [`${lot.listingTxid}:${lot.lotIndex}`,
    lot.listedHeight])));
  const keys = new Set(listed.flatMap((lots) => [...lots.keys()]));
  const agreed = new Map<string, number>();
  for (const key of keys) {
    const given = listed.filter((lots) => lots.has(key)).map((lots) => lots.get(key));
    const numbers = [...new Set(given.filter((height): height is number => typeof height === 'number'))];
    if (numbers.length > 1) {
      warnListedHeightsOnce(`lot ${key} at ${numbers.sort((a, b) => a - b).join(', ')}`);
      return new Map();
    }
    if (numbers.length === 0 || given.some((height) => typeof height !== 'number')) continue;
    const [height] = numbers;
    const omitting = views.find((view, index) => !listed[index].has(key) && reachedHeight(view) >= height
      && view.total <= view.lots.length);
    if (omitting) {
      warnListedHeightsOnce(`lot ${key} listed at ${height} is missing from a node at ${reachedHeight(omitting)}`);
      return new Map();
    }
    if (listed.every((lots) => lots.has(key))) agreed.set(key, height);
  }
  return agreed;
}
