// The two explorer answers the market page reads for the last trade price (market/last-trade.ts), kept to the fields
// it uses: which recent blocks hold a BUY (/explorer/blocks), and the BUYs of one block (/explorer/block/<height>).
import { MAX_BUY_LOTS } from 'zerosats-validator/consensus/params';
import {
  isSafeIntegerAtLeast, requireDecimal, requireHash, requireRecord, throwInvalid,
} from './node-validation-helpers';

// Twenty-seventh review L2: bounds on what one answer may hold, past which it fails the check (the page shows "—").
// A page lists at most the node's page size of blocks; a BUY spends at most MAX_BUY_LOTS lots; a block answer holds
// at most this many transactions (the 1 MB byte bound comes first for any real block); an amount has at most 30
// digits (a u64 has 20).
export const MAX_EXPLORER_PAGE_BLOCKS = 50;
export const MAX_EXPLORER_BLOCK_TRANSACTIONS = 10_000;
const MAX_AMOUNT_DIGITS = 30;

export type ExplorerBlocksView = { height: number; blocks: Array<{ height: number; buys: number }> };
export type ExplorerTradeLot = { amountAtomic: string; priceSats: string };
export type ExplorerBlockView = {
  height: number;
  blockHash: string;
  // The valid BUYs of the block in block order, each with the lots it bought.
  buys: Array<{ txid: string; lots: ExplorerTradeLot[] }>;
};

export function validateExplorer(path: string, value: unknown): ExplorerBlocksView | ExplorerBlockView {
  return path.startsWith('/explorer/blocks') ? validateBlocks(value) : validateBlock(value);
}

function validateBlocks(value: unknown): ExplorerBlocksView {
  const view = requireRecord(value, 'explorer.blocks');
  if (!isSafeIntegerAtLeast(view.height, -1) || !Array.isArray(view.blocks)
    || view.blocks.length > MAX_EXPLORER_PAGE_BLOCKS) {
    throwInvalid('explorer.blocks', 'has an invalid height or block list');
  }
  return {
    height: view.height,
    blocks: view.blocks.map((item, index) => {
      const block = requireRecord(item, `explorer.blocks[${index}]`);
      const counts = requireRecord(block.counts, `explorer.blocks[${index}].counts`);
      const buys = counts.BUY ?? 0;
      if (!isSafeIntegerAtLeast(block.height) || !isSafeIntegerAtLeast(buys)) {
        throwInvalid(`explorer.blocks[${index}]`, 'has an invalid height or BUY count');
      }
      return { height: block.height, buys };
    }),
  };
}

function validateBlock(value: unknown): ExplorerBlockView {
  const block = requireRecord(value, 'explorer.block');
  if (!isSafeIntegerAtLeast(block.height) || !Array.isArray(block.transactions)
    || block.transactions.length > MAX_EXPLORER_BLOCK_TRANSACTIONS) {
    throwInvalid('explorer.block', 'has an invalid height or transaction list');
  }
  const buys: ExplorerBlockView['buys'] = [];
  block.transactions.forEach((item, index) => {
    const transaction = requireRecord(item, `explorer.block.transactions[${index}]`);
    if (transaction.type !== 'BUY' || transaction.valid !== true) return;
    const field = `explorer.block.transactions[${index}]`;
    if (!Array.isArray(transaction.lots) || transaction.lots.length > MAX_BUY_LOTS) {
      throwInvalid(field, `has no lot list of at most ${MAX_BUY_LOTS} lots`);
    }
    buys.push({
      txid: requireHash(transaction.txid, `${field}.txid`),
      lots: transaction.lots.map((lotItem, lotIndex) => {
        const lot = requireRecord(lotItem, `${field}.lots[${lotIndex}]`);
        return { amountAtomic: requireAmount(lot.amountAtomic, `${field}.lots[${lotIndex}].amountAtomic`),
          priceSats: requireAmount(lot.priceSats, `${field}.lots[${lotIndex}].priceSats`) };
      }),
    });
  });
  return { height: block.height, blockHash: requireHash(block.blockHash, 'explorer.block.blockHash'), buys };
}

function requireAmount(value: unknown, field: string): string {
  const amount = requireDecimal(value, field);
  if (amount.length > MAX_AMOUNT_DIGITS) throwInvalid(field, `has more than ${MAX_AMOUNT_DIGITS} digits`);
  return amount;
}
