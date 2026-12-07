import { describe, expect, it } from 'vitest';
import type { MarketLotView, MarketLotsView } from '../src/api/node-market-types';
import { holdsMoreLotsThanRead, projectAgreeingMarketLots } from '../src/api/node-market-lots';
import { LATER_PAGES_MAX_AGE_MS, readAllMarketLots } from '../src/api/node-market-lot-pages';
import type { LaterPagesCache } from '../src/api/node-market-lot-pages';

type Query = { offset?: number; limit?: number };

function lot(index: number, unitPriceSats = 10): MarketLotView {
  return {
    listingTxid: index.toString(16).padStart(64, '0'), lotIndex: 0, unitPriceSats,
    priceSats: String(unitPriceSats * 10_000), valueAtomic: '1000000000000', status: 'open',
    nodePayoutScriptHex: null, assignedStakeTxid: null,
  };
}

// A node holding `book`, sorted as the node sorts; `onRead` may change the book between pages.
function fakeNode(book: { height: number; lots: MarketLotView[] }, onRead: (call: number) => void = () => undefined) {
  const queries: Query[] = [];
  const client = {
    marketLots: async (query: Query): Promise<MarketLotsView> => {
      queries.push(query);
      onRead(queries.length);
      const offset = query.offset ?? 0;
      return { height: book.height, total: book.lots.length, offset,
        lots: book.lots.slice(offset, offset + (query.limit ?? 100)) };
    },
  };
  return { client, queries };
}

const range = (from: number, count: number, price?: number) => (
  Array.from({ length: count }, (_, index) => lot(from + index, price)));
const keys = (view: MarketLotsView) => view.lots.map((row) => row.listingTxid);

describe('reading every market lot of a node', () => {
  it('reads one page, as before, when the market holds at most 500 lots', async () => {
    const node = fakeNode({ height: 100, lots: range(0, 500) });
    const view = await readAllMarketLots(node.client, {});
    expect(node.queries).toEqual([{ limit: 500 }]);
    expect(view.lots).toHaveLength(500);
  });

  it('reads 1,200 lots in three pages, each lot once and in the node order', async () => {
    const book = { height: 100, lots: range(0, 1_200) };
    const node = fakeNode(book);
    const view = await readAllMarketLots(node.client, {});
    expect(node.queries).toEqual([{ limit: 500 }, { offset: 500, limit: 500 }, { offset: 1_000, limit: 500 }]);
    expect(keys(view)).toEqual(book.lots.map((row) => row.listingTxid));
  });

  it('reads all pages once more when a block lands between pages, with no lot twice or left out', async () => {
    // Before page 2 a block sells lot 3 and lists two new lots: rows shift by one across the page border.
    const book = { height: 100, lots: range(0, 1_200) };
    const node = fakeNode(book, (call) => {
      if (call !== 2) return;
      book.height = 101;
      book.lots = [...book.lots.slice(0, 3), ...book.lots.slice(4), ...range(5_000, 2)];
    });
    const view = await readAllMarketLots(node.client, {});
    expect(node.queries).toHaveLength(2 + 3);
    expect(view.height).toBe(101);
    expect(view.total).toBe(1_201);
    expect(keys(view)).toEqual(book.lots.map((row) => row.listingTxid));
    expect(new Set(keys(view)).size).toBe(1_201);
  });

  it('notices a page that overlaps the one before at the same height and total', async () => {
    // Page 2 alone answers from a different order (a reorg at the same height): its first row repeats lot 0.
    const rows = range(0, 600);
    const book = { height: 100, lots: rows };
    const node = fakeNode(book, (call) => {
      book.lots = call === 2 ? [...rows.slice(0, 500), lot(0), ...rows.slice(501)] : rows;
    });
    const view = await readAllMarketLots(node.client, {});
    expect(node.queries).toHaveLength(2 + 2);
    expect(new Set(keys(view)).size).toBe(600);
  });

  it('fails this node when the market changes during both reads', async () => {
    const book = { height: 100, lots: range(0, 700) };
    const node = fakeNode(book, (call) => {
      if (call % 2 === 0) book.height += 1;
    });
    await expect(readAllMarketLots(node.client, {})).rejects.toMatchObject({ code: 'MARKET_LOTS_CHANGED' });
    expect(node.queries).toHaveLength(4);
  });

  it('stops at 5,000 lots, the cheapest ones', async () => {
    const node = fakeNode({ height: 100, lots: range(0, 6_000) });
    const view = await readAllMarketLots(node.client, {});
    expect(node.queries).toHaveLength(10);
    expect(view.lots).toHaveLength(5_000);
    expect(view.lots.at(-1)?.listingTxid).toBe(lot(4_999).listingTxid);
    expect(holdsMoreLotsThanRead([view])).toBe(true);
  });

  it('says the market holds no more than was read when every page was read', async () => {
    for (const count of [500, 1_200, 5_000]) {
      const view = await readAllMarketLots(fakeNode({ height: 100, lots: range(0, count) }).client, {});
      expect(holdsMoreLotsThanRead([view])).toBe(false);
    }
  });
});

describe('the ladder refresh with more than 500 lots', () => {
  it('reads the first page only, until a new block, a new lot count, or two minutes', async () => {
    const book = { height: 100, lots: range(0, 1_200) };
    const node = fakeNode(book);
    const cache: LaterPagesCache = new Map();
    let now = 0;
    const reuse = { cache, url: 'https://n1.example', now: () => now };
    await readAllMarketLots(node.client, {}, reuse);
    expect(node.queries).toHaveLength(3);
    now += 15_000;
    const again = await readAllMarketLots(node.client, {}, reuse);
    expect(node.queries).toHaveLength(4);
    expect(again.lots).toHaveLength(1_200);
    book.height = 101;
    await readAllMarketLots(node.client, {}, reuse);
    expect(node.queries).toHaveLength(7);
    book.lots = book.lots.slice(1);
    await readAllMarketLots(node.client, {}, reuse);
    expect(node.queries).toHaveLength(10);
    now += LATER_PAGES_MAX_AGE_MS;
    await readAllMarketLots(node.client, {}, reuse);
    expect(node.queries).toHaveLength(13);
  });

  it('reads the one page every refresh, as before, when the market holds at most 500 lots', async () => {
    const node = fakeNode({ height: 100, lots: range(0, 500) });
    const cache: LaterPagesCache = new Map();
    let now = 0;
    for (let refresh = 0; refresh < 4; refresh += 1, now += 15_000) {
      await readAllMarketLots(node.client, {}, { cache, url: 'https://n1.example', now: () => now });
    }
    expect(node.queries).toEqual(Array(4).fill({ limit: 500 }));
    expect(cache.size).toBe(0);
  });

  it('shows a mempool spend on a later page within 45 seconds', async () => {
    const book = { height: 100, lots: range(0, 600) };
    const node = fakeNode(book);
    const cache: LaterPagesCache = new Map();
    let now = 0;
    const reuse = { cache, url: 'https://n1.example', now: () => now };
    await readAllMarketLots(node.client, {}, reuse);
    book.lots = book.lots.map((row, index) => (index === 550
      ? { ...row, anchorSpentInMempool: true, anchorSpendingTxid: 'c'.repeat(64) } : row));
    const spent = async () => (await readAllMarketLots(node.client, {}, reuse)).lots[550].anchorSpentInMempool;
    now = 30_000;
    expect(await spent()).toBeUndefined();
    now = 45_000;
    expect(await spent()).toBe(true);
  });

  it('shows prices that lie past the first 500 lots', async () => {
    const node = fakeNode({ height: 100, lots: [...range(0, 600, 10), ...range(600, 100, 12)] });
    const lots = projectAgreeingMarketLots([await readAllMarketLots(node.client, {})]);
    expect(lots.filter((row) => row.unitPriceSats === 12)).toHaveLength(100);
  });
});
