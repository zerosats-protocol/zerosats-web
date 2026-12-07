import { describe, expect, it } from 'vitest';
import type { TransactionSummary } from '../src/api/types';
import { createBuySummary } from '../src/market/transaction-summaries';
import { forgetLocalBuys, pendingBuyFromSummary, readLocalBuys, rememberLocalBuy } from '../src/wallet/local-buys';
import { deriveWalletHistory } from '../src/wallet/wallet-history';

const copy = {
  seller: 'Seller', referrer: 'Referrer', protocol: 'Protocol', node: 'Node', anchor: 'Anchor',
  buyerFee: 'Buyer fee',
} as Parameters<typeof createBuySummary>[0]['copy'];
const listingTxid = 'a'.repeat(64);
const buyTxid = 'c'.repeat(64);

function buySummary(unitPrices: readonly number[]): TransactionSummary {
  const summary = createBuySummary({
    lots: unitPrices.map((unitPriceSats, lotIndex) => ({
      listingId: listingTxid, lotIndex, priceSats: String(unitPriceSats * 10_000),
      valueAtomic: '1000000000000', unitPriceSats,
    })),
    noReferrerPayoutScriptHex: `5120${'11'.repeat(32)}`,
    hasReferrer: false,
    networkFeeSats: 500n,
    copy,
  });
  if ('reasonCode' in summary) throw new Error(summary.reasonCode);
  return summary;
}

describe('pending buy rows', () => {
  it('takes the lot count, ZSAT and lot prices from the quoted BUY summary', () => {
    expect(pendingBuyFromSummary(buySummary([10, 10]), buyTxid)).toEqual({
      kind: 'buy', txid: buyTxid, lotCount: 2, amountAtomic: 2_000_000_000_000n, unitPriceSats: 10n, sats: 200_000n,
    });
  });

  it('leaves the unit price out when the selected lots have different prices', () => {
    const entry = pendingBuyFromSummary(buySummary([10, 11]), buyTxid);
    expect(entry).toEqual({ kind: 'buy', txid: buyTxid, lotCount: 2, amountAtomic: 2_000_000_000_000n, sats: 210_000n });
  });

  it('builds no row from a summary of another kind', () => {
    expect(pendingBuyFromSummary({ ...buySummary([10]), kind: 'cancel' }, buyTxid)).toBeNull();
  });

  it('shows a remembered buy as pending for its own wallet only, and forgets it once confirmed', () => {
    const entry = pendingBuyFromSummary(buySummary([10]), buyTxid)!;
    rememberLocalBuy('owner-a', entry);
    expect(readLocalBuys('owner-b')).toEqual([]);
    const history = deriveWalletHistory({ notes: [], listings: [], sales: [] }, readLocalBuys('owner-a'));
    expect(history).toEqual([{ ...entry, height: null, status: 'pending' }]);
    forgetLocalBuys(new Set([buyTxid]));
    expect(readLocalBuys('owner-a')).toEqual([]);
  });

  it('prefers the scanned BUY notes over the remembered quote once the block is scanned', () => {
    const entry = pendingBuyFromSummary(buySummary([10]), buyTxid)!;
    const scannedNote = { txid: buyTxid, height: 120, kind: 'BUY', value: '999000000000' };
    const history = deriveWalletHistory({ notes: [scannedNote] as never, listings: [], sales: [] }, [entry]);
    expect(history).toEqual([{
      kind: 'buy', txid: buyTxid, height: 120, lotCount: 1, amountAtomic: 999_000_000_000n, status: 'confirmed',
    }]);
  });
});
