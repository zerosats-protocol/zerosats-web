import { describe, expect, it, vi } from 'vitest';
import type { ExplorerBlockView } from '../src/api/node-explorer-validation';
import { MAX_BUY_LOTS } from 'zerosats-validator/consensus/params';
import { MAX_EXPLORER_BLOCK_TRANSACTIONS, validateExplorer } from '../src/api/node-explorer-validation';
import { hasBoundedNodeBody } from '../src/api/node-price-body';
import {
  EXPLORER_PAGE_BLOCKS, LAST_TRADE_BLOCK_READS, LAST_TRADE_PAGES, formatTradePrice, readLastTrade,
  tradePriceHundredths, type LastTradeReader,
} from '../src/market/last-trade';

const ZSAT = 100_000_000n;
const txid = (n: number) => n.toString(16).padStart(64, '0');
const lot = (zsat: bigint, unitPrice: bigint) => ({ amountAtomic: String(zsat * ZSAT), priceSats: String(zsat * unitPrice) });
const block = (height: number, buys: ExplorerBlockView['buys']): ExplorerBlockView => ({
  height, blockHash: 'ab'.repeat(32), buys });

// A chain from 0 to tip whose blocks in `buys` hold that many BUYs; the reader counts its requests.
function chain(tip: number, blocks: Record<number, ExplorerBlockView>, confirm?: Record<number, ExplorerBlockView>) {
  const calls: string[] = [];
  const reader: LastTradeReader = {
    blocks: vi.fn(async (cursor, limit) => {
      calls.push(`blocks ${cursor}`);
      const from = cursor === null ? tip : cursor - 1;
      const heights = Array.from({ length: Math.max(0, Math.min(limit, from + 1)) }, (_, index) => from - index);
      return { height: tip, blocks: heights.map((height) => ({ height, buys: blocks[height]?.buys.length ?? 0 })) };
    }),
    block: vi.fn(async (height) => {
      calls.push(`block ${height}`);
      return blocks[height] ?? block(height, []);
    }),
    ...(confirm ? { confirmBlock: async (height: number) => {
      calls.push(`confirm ${height}`);
      if (!confirm[height]) throw new Error('404');
      return confirm[height];
    } } : {}),
  };
  return { reader, calls };
}

describe('the last trade price', () => {
  // CTO 12-08 item 3: a BUY of several lots at different prices is priced at its total over its ZSAT.
  it('prices a BUY at its total price over the ZSAT it bought, in hundredths rounded half up', () => {
    expect(tradePriceHundredths([lot(10_000n, 20n)])).toBe(2000n);
    expect(tradePriceHundredths([lot(10_000n, 20n), lot(30_000n, 15n)])).toBe(1625n);
    expect(tradePriceHundredths([{ amountAtomic: String(3n * ZSAT), priceSats: '50' }])).toBe(1667n);
    expect(tradePriceHundredths([])).toBeNull();
    expect(formatTradePrice(2000n, 'en')).toBe('20');
    expect(formatTradePrice(1625n, 'en')).toBe('16.25');
    expect(formatTradePrice(123405n, 'en')).toBe('1,234.05');
  });

  it('is the newest valid BUY, the last in its block', async () => {
    const { reader, calls } = chain(334_300, {
      334_288: block(334_288, [{ txid: txid(1), lots: [lot(10_000n, 18n)] }, { txid: txid(2), lots: [lot(10_000n, 20n)] }]),
      334_250: block(334_250, [{ txid: txid(3), lots: [lot(10_000n, 15n)] }]),
    });
    expect(await readLastTrade(reader, null)).toEqual({ tip: 334_300,
      trade: { height: 334_288, txid: txid(2), priceHundredths: 2000n } });
    expect(calls).toEqual(['blocks null', 'block 334288']);
  });

  it('reads at most two pages and three blocks the first time, and only new blocks later', async () => {
    const quiet = chain(334_300, {});
    expect(await readLastTrade(quiet.reader, null)).toEqual({ tip: 334_300, trade: null });
    expect(quiet.calls).toEqual(['blocks null', `blocks ${334_300 - EXPLORER_PAGE_BLOCKS + 1}`]);
    expect(quiet.calls).toHaveLength(LAST_TRADE_PAGES);
    // Each of these blocks counts a BUY the replay refused: the explorer lists no valid BUY in them.
    const refused = Object.fromEntries([334_299, 334_298, 334_297, 334_296].map((height) => [height,
      block(height, [{ txid: txid(9), lots: [] }])]));
    const first = chain(334_300, refused);
    const state = await readLastTrade(first.reader, null);
    expect(state).toEqual({ tip: 334_300, trade: null });
    expect(first.calls.filter((call) => call.startsWith('block '))).toHaveLength(LAST_TRADE_BLOCK_READS);
    const later = chain(334_303, { 334_302: block(334_302, [{ txid: txid(4), lots: [lot(10_000n, 16n)] }]) });
    expect(await readLastTrade(later.reader, state)).toEqual({ tip: 334_303,
      trade: { height: 334_302, txid: txid(4), priceHundredths: 1600n } });
    expect(later.calls).toEqual(['blocks null', 'block 334302']);
    expect(later.reader.blocks).toHaveBeenCalledWith(null, EXPLORER_PAGE_BLOCKS);
  });

  // Twenty-seventh review L4: more new blocks than a page since the last read are read over two pages.
  it('reads a second page later when the new blocks fill the first', async () => {
    const previous = { tip: 334_200, trade: null };
    const away = chain(334_300, { 334_240: block(334_240, [{ txid: txid(6), lots: [lot(10_000n, 17n)] }]) });
    expect(await readLastTrade(away.reader, previous)).toEqual({ tip: 334_300,
      trade: { height: 334_240, txid: txid(6), priceHundredths: 1700n } });
    expect(away.calls).toEqual(['blocks null', 'blocks 334251', 'block 334240']);
    const short = chain(334_230, {});
    await readLastTrade(short.reader, previous);
    expect(short.calls).toEqual(['blocks null']);
  });

  // Twenty-seventh review L7: an answer for another height than the one asked for is not used.
  it('refuses a block answered for another height', async () => {
    const buy = block(334_288, [{ txid: txid(2), lots: [lot(10_000n, 20n)] }]);
    const wrong = chain(334_300, { 334_288: { ...buy, height: 334_287 } });
    await expect(readLastTrade(wrong.reader, null)).rejects.toThrow(RangeError);
    const previous = { tip: 334_280, trade: { height: 334_270, txid: txid(1), priceHundredths: 1500n } };
    expect(await readLastTrade(chain(334_300, { 334_288: buy }, { 334_288: { ...buy, height: 334_289 } }).reader,
      previous)).toBe(previous);
  });

  it('keeps the previous trade when the new blocks hold none', async () => {
    const previous = { tip: 334_300, trade: { height: 334_288, txid: txid(2), priceHundredths: 2000n } };
    const { reader, calls } = chain(334_301, {});
    expect(await readLastTrade(reader, previous)).toEqual({ ...previous, tip: 334_301 });
    expect(calls).toEqual(['blocks null']);
  });

  it('is shown only when a second agreeing node reports the same trade', async () => {
    const buy = block(334_288, [{ txid: txid(2), lots: [lot(10_000n, 20n)] }]);
    const agreed = chain(334_300, { 334_288: buy }, { 334_288: buy });
    expect((await readLastTrade(agreed.reader, null))?.trade?.txid).toBe(txid(2));
    expect(agreed.calls).toEqual(['blocks null', 'block 334288', 'confirm 334288']);
    const other = block(334_288, [{ txid: txid(2), lots: [lot(10_000n, 21n)] }]);
    expect(await readLastTrade(chain(334_300, { 334_288: buy }, { 334_288: other }).reader, null)).toBeNull();
    expect(await readLastTrade(chain(334_300, { 334_288: buy }, {}).reader, null)).toBeNull();
  });

  // Twenty-seventh review M1: a second node one block behind keeps the trade shown, and the next height reads again.
  it('keeps the previous trade while the second node has not reached a newer one', async () => {
    const previous = { tip: 334_300, trade: { height: 334_288, txid: txid(2), priceHundredths: 2000n } };
    const newer = block(334_301, [{ txid: txid(5), lots: [lot(10_000n, 22n)] }]);
    const behind = chain(334_301, { 334_301: newer }, {});
    expect(await readLastTrade(behind.reader, previous)).toBe(previous);
    expect(behind.calls).toEqual(['blocks null', 'block 334301', 'confirm 334301']);
    const caughtUp = chain(334_302, { 334_301: newer }, { 334_301: newer });
    expect(await readLastTrade(caughtUp.reader, previous)).toEqual({ tip: 334_302,
      trade: { height: 334_301, txid: txid(5), priceHundredths: 2200n } });
  });
});

describe('the explorer answers it reads', () => {
  // Twenty-seventh review L2: an answer past these bounds fails the check.
  it('refuse amounts of more than 30 digits and lists past their bounds', () => {
    const buy = (lots: unknown[]) => ({ height: 9, blockHash: 'cd'.repeat(32),
      transactions: [{ txid: txid(3), type: 'BUY', valid: true, lots }] });
    const invalid = expect.objectContaining({ code: 'INVALID_RESPONSE' });
    expect(() => validateExplorer('/explorer/block/9', buy([{ amountAtomic: '1'.repeat(30), priceSats: '2' }])))
      .not.toThrow();
    expect(() => validateExplorer('/explorer/block/9', buy([{ amountAtomic: '1'.repeat(31), priceSats: '2' }])))
      .toThrow(invalid);
    const lots = (count: number) => Array.from({ length: count }, () => ({ amountAtomic: '1', priceSats: '2' }));
    expect(() => validateExplorer('/explorer/block/9', buy(lots(MAX_BUY_LOTS)))).not.toThrow();
    expect(() => validateExplorer('/explorer/block/9', buy(lots(MAX_BUY_LOTS + 1)))).toThrow(invalid);
    expect(() => validateExplorer('/explorer/block/9', { height: 9, blockHash: 'cd'.repeat(32),
      transactions: Array.from({ length: MAX_EXPLORER_BLOCK_TRANSACTIONS + 1 }, () => ({ type: 'MINT' })) }))
      .toThrow(invalid);
    expect(() => validateExplorer('/explorer/blocks?limit=50', { height: 99, blocks: Array.from({ length: 51 },
      (_, index) => ({ height: 99 - index, counts: {} })) })).toThrow(invalid);
  });


  it('keep the BUY counts and the valid BUYs with their lots, and are read with a byte bound', () => {
    expect(validateExplorer('/explorer/blocks?limit=50', { height: 9, blocks: [
      { height: 9, counts: { BUY: 2, LIST: 1 } }, { height: 8, counts: {} }] }))
      .toEqual({ height: 9, blocks: [{ height: 9, buys: 2 }, { height: 8, buys: 0 }] });
    expect(validateExplorer('/explorer/block/9', { height: 9, blockHash: 'cd'.repeat(32), transactions: [
      { txid: txid(1), type: 'BUY', valid: false, reason: 'refused' },
      { txid: txid(2), type: 'LIST', valid: true, lots: [] },
      { txid: txid(3), type: 'BUY', valid: true, lots: [{ amountAtomic: '1000000000000', priceSats: '200000' }] },
    ] })).toEqual({ height: 9, blockHash: 'cd'.repeat(32), buys: [
      { txid: txid(3), lots: [{ amountAtomic: '1000000000000', priceSats: '200000' }] }] });
    expect(() => validateExplorer('/explorer/block/9', { height: 9, blockHash: 'cd'.repeat(32), transactions: [
      { txid: txid(3), type: 'BUY', valid: true, lots: [{ amountAtomic: '-1', priceSats: '2' }] }] }))
      .toThrow(expect.objectContaining({ code: 'INVALID_RESPONSE' }));
    expect(hasBoundedNodeBody('/explorer/blocks?limit=50')).toBe(true);
    expect(hasBoundedNodeBody('/explorer/block/9')).toBe(true);
  });
});
