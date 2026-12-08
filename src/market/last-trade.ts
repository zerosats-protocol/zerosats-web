// The last trade price the market page shows beside the reference price (signet 12-08): the price of the newest valid
// BUY, read from the nodes' explorer answers. For display only: nothing is built or signed from it.
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';
import {
  MAX_EXPLORER_PAGE_BLOCKS, type ExplorerBlockView, type ExplorerBlocksView, type ExplorerTradeLot,
} from '../api/node-explorer-validation';

export type LastTrade = {
  height: number;
  txid: string;
  // sats per ZSAT in hundredths: the BUY's total price over the ZSAT it bought, rounded half up.
  priceHundredths: bigint;
};

// The request bound. A read pages back over the blocks since the previous read (all blocks on a first read), at most
// LAST_TRADE_PAGES pages of EXPLORER_PAGE_BLOCKS blocks (the node's page size), and stops at the first page that holds
// a BUY or reaches blocks already read. It then opens at most LAST_TRADE_BLOCK_READS blocks that hold a BUY (a BUY the
// replay refused counts there too), and one more on a second node to confirm the trade found.
export const EXPLORER_PAGE_BLOCKS = MAX_EXPLORER_PAGE_BLOCKS;
export const LAST_TRADE_PAGES = 2;
export const LAST_TRADE_BLOCK_READS = 3;

export type LastTradeReader = {
  blocks: (cursor: number | null, limit: number) => Promise<ExplorerBlocksView>;
  block: (height: number) => Promise<ExplorerBlockView>;
  // The same block from a second agreeing node; absent when only one node agrees.
  confirmBlock?: (height: number) => Promise<ExplorerBlockView>;
};

export type LastTradeState = { tip: number; trade: LastTrade | null };

// A BUY of several lots at different prices: its price is the sum of the lots' prices over the sum of their ZSAT,
// the average unit price weighted by amount, which is what the buyer paid per ZSAT.
export function tradePriceHundredths(lots: readonly ExplorerTradeLot[]): bigint | null {
  const sats = lots.reduce((sum, lot) => sum + BigInt(lot.priceSats), 0n);
  const atomic = lots.reduce((sum, lot) => sum + BigInt(lot.amountAtomic), 0n);
  if (atomic <= 0n || sats <= 0n) return null;
  return (sats * ATOMIC_PER_ZSAT * 200n + atomic) / (atomic * 2n);
}

// The newest valid BUY of a block with a price: the last in block order.
export function lastTradeInBlock(block: ExplorerBlockView): LastTrade | null {
  for (const buy of [...block.buys].reverse()) {
    const priceHundredths = tradePriceHundredths(buy.lots);
    if (priceHundredths !== null) return { height: block.height, txid: buy.txid, priceHundredths };
  }
  return null;
}

const sameTrade = (left: LastTrade | null, right: LastTrade | null) => left !== null && right !== null
  && left.height === right.height && left.txid === right.txid && left.priceHundredths === right.priceHundredths;

// The blocks since previous, newest first, that hold a BUY. Twenty-seventh review L4: a later read whose new blocks
// fill a page (the page was away for more than a page of blocks) reads the next page too, within the same bound.
async function blocksWithBuys(read: LastTradeReader, previous: LastTradeState | null) {
  const heights: number[] = [];
  let cursor: number | null = null;
  let tip: number | null = null;
  for (let page = 0; page < LAST_TRADE_PAGES; page += 1) {
    const view = await read.blocks(cursor, EXPLORER_PAGE_BLOCKS);
    tip ??= view.height;
    const fresh = view.blocks.filter((block) => previous === null || block.height > previous.tip);
    heights.push(...fresh.filter((block) => block.buys > 0).map((block) => block.height));
    if (heights.length > 0 || fresh.length < view.blocks.length || view.blocks.length < EXPLORER_PAGE_BLOCKS) break;
    cursor = view.blocks.at(-1)!.height;
  }
  return { tip: tip ?? previous?.tip ?? -1, heights: heights.sort((left, right) => right - left) };
}

// Twenty-seventh review L7: a node that answers with another block than the one asked for fails the read.
async function blockAt(read: (height: number) => Promise<ExplorerBlockView>, height: number) {
  const block = await read(height);
  if (block.height !== height) throw new RangeError(`explorer block ${block.height} answered for ${height}`);
  return block;
}

// The last trade after the blocks since previous: a newer trade, confirmed by a second node when there is one, or the
// previous trade. When the second node does not report the same trade (it may be a block behind, twenty-seventh review
// M1), the read changes nothing: previous comes back as it was, its tip included, so the next block reads the same
// blocks again; a first read then gives null and is made again in full.
export async function readLastTrade(read: LastTradeReader,
  previous: LastTradeState | null): Promise<LastTradeState | null> {
  const { tip, heights } = await blocksWithBuys(read, previous);
  for (const height of heights.slice(0, LAST_TRADE_BLOCK_READS)) {
    const trade = lastTradeInBlock(await blockAt(read.block, height));
    if (trade === null) continue;
    if (!read.confirmBlock) return { tip, trade };
    const confirmed = await blockAt(read.confirmBlock, height).then(lastTradeInBlock, () => null);
    return sameTrade(trade, confirmed) ? { tip, trade } : previous;
  }
  return { tip, trade: previous?.trade ?? null };
}

export function formatTradePrice(priceHundredths: bigint, locale: string): string {
  const whole = priceHundredths / 100n;
  const cents = priceHundredths % 100n;
  const wholeText = whole.toLocaleString(locale);
  if (cents === 0n) return wholeText;
  const decimal = (1.5).toLocaleString(locale).charAt(1);
  return `${wholeText}${decimal}${cents.toString().padStart(2, '0')}`;
}
