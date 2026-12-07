// Sales of this wallet's own lots, read from the public BUY records in each scanned block (newCommitments entries of
// type BUY: sourceData names the listing and lot). Nothing here is secret; the cursor keeps it in memory only.
import type { NoteScanBlock } from '../api/node-client';
import type { ScannedSale } from './scan-cursor';

const TXID_PATTERN = /^[0-9a-f]{64}$/;
const ATOMIC_AMOUNT_PATTERN = /^(0|[1-9][0-9]*)$/;

// A node's record is untrusted: only a well-formed BUY whose commitment is one of the block's own leaves counts, the
// same condition the validator scanner applies before it recognizes a note.
function saleFromRecord(
  block: NoteScanBlock,
  record: NonNullable<NoteScanBlock['newCommitments']>[number],
): ScannedSale | null {
  if (record.type !== 'BUY' || typeof record.txid !== 'string' || !TXID_PATTERN.test(record.txid)) return null;
  if (!block.leaves.includes(record.commitment)) return null;
  const sourceData = record.sourceData;
  if (sourceData === undefined || sourceData === null || typeof sourceData !== 'object') return null;
  const { listingTxid, lotIndex, valueAtomic } = sourceData;
  if (typeof listingTxid !== 'string' || !TXID_PATTERN.test(listingTxid)) return null;
  if (typeof lotIndex !== 'number' || !Number.isSafeInteger(lotIndex) || lotIndex < 0) return null;
  if (typeof valueAtomic !== 'string' || !ATOMIC_AMOUNT_PATTERN.test(valueAtomic)) return null;
  return { listingTxid, lotIndex, txid: record.txid, height: block.height, valueAtomic };
}

// The new blocks' sales of the given listings, appended to the earlier ones. A lot is sold at most once, so a second
// record for the same listing and lot is ignored.
export function collectSales(
  blocks: readonly NoteScanBlock[],
  ownListingTxids: ReadonlySet<string>,
  earlierSales: readonly ScannedSale[],
): ScannedSale[] {
  const sales = [...earlierSales];
  const soldLots = new Set(earlierSales.map((sale) => `${sale.listingTxid}:${sale.lotIndex}`));
  for (const block of blocks) {
    for (const record of block.newCommitments ?? []) {
      const sale = saleFromRecord(block, record);
      if (sale === null || !ownListingTxids.has(sale.listingTxid)) continue;
      const lotKey = `${sale.listingTxid}:${sale.lotIndex}`;
      if (soldLots.has(lotKey)) continue;
      soldLots.add(lotKey);
      sales.push(sale);
    }
  }
  return sales;
}
