import { describe, expect, it } from 'vitest';
import { selectNotes } from 'zerosats-validator/wallet-api';
import { ATOMIC_PER_ZSAT, VOUCHER_PRICE_SATS } from 'zerosats-validator/consensus/params';
import { createVoucherBuySummary } from '../src/wallet/voucher-buy';
import { createNodeTransferSummary, withNodeVoucherBuyCount } from '../src/wallet/node-transaction-summary';
import { requireTransferVouchers } from '../src/wallet/transfer-voucher-balance';
import { requirePositiveTransferAmount } from '../src/wallet/transfer-amount-validation';
import { createListingSummary, createBuySummary, createCancelSummary } from '../src/market/transaction-summaries';
import { requireVerifiedBuyLots, selectOwnedCancelListings } from '../src/wallet/node-market-validation';

describe('nodes-mode transaction intents', () => {
  it('uses validator note selection to plan a spend or a required merge', () => {
    const spendPlan = selectNotes({
      notes: [
        { commitment: 'note-a', valueAtomic: '4', spent: false },
        { commitment: 'note-b', valueAtomic: '5', spent: false },
        { commitment: 'note-c', valueAtomic: '6', spent: false },
      ],
      amountAtomic: 8n,
    });
    expect(spendPlan).toEqual({
      step: 'SPEND',
      inputs: [
        { commitment: 'note-c', valueAtomic: '6', spent: false },
        { commitment: 'note-b', valueAtomic: '5', spent: false },
      ],
      stepsAfterThis: 0,
    });
    const mergePlan = selectNotes({
      notes: [
        { commitment: 'note-a', valueAtomic: '4', spent: false },
        { commitment: 'note-b', valueAtomic: '4', spent: false },
        { commitment: 'note-c', valueAtomic: '4', spent: false },
        { commitment: 'note-d', valueAtomic: '4', spent: false },
      ],
      amountAtomic: 12n,
    });
    expect(mergePlan.step).toBe('MERGE');
    expect(mergePlan.inputs.map((note) => note.commitment)).toEqual(['note-a', 'note-b']);
    expect(mergePlan.stepsAfterThis).toBe(1);
  });

  it('stores the transfer recipient, exact atomic amount, payer mode and voucher debit', () => {
    const summary = createNodeTransferSummary({
      recipient: 'rzsat1recipient',
      amountZsat: 23n,
      networkFeeSats: 456n,
      privacyMode: 'full',
      voucherDebit: 2n,
      purpose: 'Transfer',
    });
    expect(summary.transferRecipient).toBe('rzsat1recipient');
    expect(summary.transferAmountAtomic).toBe(23n * ATOMIC_PER_ZSAT);
    expect(summary.networkFeePayer).toBe('node');
    expect(summary.transferPrivacyMode).toBe('full');
    expect(summary.transferVoucherDebit).toBe(2n);
    expect(summary.outputs[0].amount).toBe(23n * ATOMIC_PER_ZSAT);
    expect(summary.outputs[0].unit).toBe('ZSAT');
  });

  it('stores the exact VOUCHER_BUY count for the nodes-mode builder', () => {
    const summary = createVoucherBuySummary(3, 500n, 'Voucher wallet', 'Payment', 'Vouchers');
    expect(summary?.outputs[0].amount).toBe(3n * VOUCHER_PRICE_SATS);
    expect(summary && withNodeVoucherBuyCount(summary, 3).voucherBuyCount).toBe(3);
  });

  it('stores the amount, lot count, and price needed by the nodes LIST builder', () => {
    const summary = createListingSummary({
      lotsAtomic: [5n * ATOMIC_PER_ZSAT, 5n * ATOMIC_PER_ZSAT, 2n * ATOMIC_PER_ZSAT],
      privacyMode: 'semi',
      priceSatsPerZsat: 40n,
      anchorSats: 300n,
      networkFeeSats: 800n,
      voucherDebitCount: 0n,
      burnAtomic: 17n,
      lotGrossPricesSats: [160n, 160n, 160n],
      copy: marketCopy,
    });
    expect(summary.marketAmountAtomic).toBe(12n * ATOMIC_PER_ZSAT);
    expect(summary.marketParts).toBe(3);
    expect(summary.marketLotsAtomic).toEqual([5n * ATOMIC_PER_ZSAT, 5n * ATOMIC_PER_ZSAT, 2n * ATOMIC_PER_ZSAT]);
    expect(summary.marketPriceSatsPerZsat).toBe(40n);
    expect(summary.marketPrivacyMode).toBe('semi');
  });

  it('stores exact BUY lot ids and CANCEL listing ids', () => {
    const buy = createBuySummary({
      lots: [{ listingId: 'a'.repeat(64), lotIndex: 2, priceSats: '12500',
        valueAtomic: '125000000000', unitPriceSats: 10 }],
      noReferrerPayoutScriptHex: '5120' + '11'.repeat(32),
      hasReferrer: false,
      networkFeeSats: 100n,
      copy: marketCopy,
    });
    expect('marketLotIds' in buy && buy.marketLotIds).toEqual([`${'a'.repeat(64)}:2`]);
    const selectedLot = { listingTxid: 'b'.repeat(64), lotIndex: 0 };
    const cancel = createCancelSummary([selectedLot], 50n, 'Anchor refund');
    expect(cancel.marketCancelLots).toEqual([selectedLot]);
  });

  it('refuses BUY when agreeing nodes have not verified any selected presignature', () => {
    expect(() => requireVerifiedBuyLots(['a'.repeat(64) + ':0'], new Map()))
      .toThrow(expect.objectContaining({ code: 'ANCHOR_PRESIGNS_UNAVAILABLE' }));
    expect(requireVerifiedBuyLots(['a'.repeat(64) + ':0'], new Map([['a'.repeat(64), new Set([0])]])))
      .toEqual([{ listingTxid: 'a'.repeat(64), lotIndex: 0 }]);
  });

  it('rejects the entire BUY when one of two selected lots lacks a verified presignature', () => {
    const listingTxid = 'a'.repeat(64);
    const selected = [`${listingTxid}:0`, `${listingTxid}:1`];
    expect(requireVerifiedBuyLots(selected, new Map([[listingTxid, new Set([0, 1])]])))
      .toEqual([{ listingTxid, lotIndex: 0 }, { listingTxid, lotIndex: 1 }]);
    expect(() => requireVerifiedBuyLots(selected, new Map([[listingTxid, new Set([0])]])))
      .toThrow(expect.objectContaining({ code: 'ANCHOR_PRESIGNS_UNAVAILABLE' }));
  });

  it('rejects the entire BUY when the same lot is selected more than once', () => {
    const listingTxid = 'a'.repeat(64);
    const duplicateSelection = [`${listingTxid}:0`, `${listingTxid}:1`, `${listingTxid}:0`];
    const verifiedLots = new Map([[listingTxid, new Set([0, 1])]]);

    expect(() => requireVerifiedBuyLots(duplicateSelection, verifiedLots))
      .toThrow(expect.objectContaining({ code: 'BUY_LOT_DUPLICATE' }));
  });

  it.each(['bad', ':', ':01', ':-1', ':1.0', ':1e0', ': 1', ':9007199254740992'])(
    'rejects the entire BUY when a selected lot id is malformed (%s)', (suffix) => {
      const listingTxid = 'a'.repeat(64);
      expect(() => requireVerifiedBuyLots(
        [`${listingTxid}:0`, `${listingTxid}${suffix}`], new Map([[listingTxid, new Set([0, 1])]]),
      )).toThrow(expect.objectContaining({ code: 'ANCHOR_PRESIGNS_UNAVAILABLE' }));
    },
  );

  it('rejects empty selections and accepts only safe integer lot ids', () => {
    const listingTxid = 'a'.repeat(64);
    const verified = new Map([[listingTxid, new Set([Number.MAX_SAFE_INTEGER])]]);
    expect(requireVerifiedBuyLots([`${listingTxid}:${Number.MAX_SAFE_INTEGER}`], verified))
      .toEqual([{ listingTxid, lotIndex: Number.MAX_SAFE_INTEGER }]);
    expect(() => requireVerifiedBuyLots([], verified))
      .toThrow(expect.objectContaining({ code: 'ANCHOR_PRESIGNS_UNAVAILABLE' }));
    expect(() => requireVerifiedBuyLots([`${listingTxid}:${Number.MAX_SAFE_INTEGER + 1}`], verified))
      .toThrow(expect.objectContaining({ code: 'ANCHOR_PRESIGNS_UNAVAILABLE' }));
  });

  it('allows CANCEL only for listing ids in this wallet scan cursor', () => {
    const own = 'b'.repeat(64);
    expect(selectOwnedCancelListings([own], [{ listingTxid: own, shareTableAtomic: ['10'] }]))
      .toEqual([{ listingTxid: own, shareTableAtomic: ['10'] }]);
    expect(() => selectOwnedCancelListings(['c'.repeat(64)], [{ listingTxid: own }]))
      .toThrow(expect.objectContaining({ code: 'CANCEL_NOT_OWNED' }));
  });

  it('accepts exactly enough full-privacy vouchers and refuses one fewer without changing modes', () => {
    expect(requireTransferVouchers(3n, 3n)).toBeUndefined();
    try {
      requireTransferVouchers(2n, 3n);
      throw new Error('expected insufficient vouchers to be rejected');
    } catch (error) {
      expect((error as { code?: string }).code).toBe('TRANSFER_VOUCHERS_INSUFFICIENT');
    }
  });

  it('rejects zero and negative transfer amounts with a dedicated code', () => {
    expect(requirePositiveTransferAmount(1n)).toBeUndefined();
    for (const amountAtomic of [0n, -1n]) {
      try {
        requirePositiveTransferAmount(amountAtomic);
        throw new Error('expected invalid TRANSFER amount to be rejected');
      } catch (error) {
        expect((error as { code?: string }).code).toBe('TRANSFER_AMOUNT_INVALID');
      }
    }
  });
});

const marketCopy = {
  seller: 'Seller', referrer: 'Referrer', protocol: 'Protocol', node: 'Node', anchor: 'Anchor',
  listing: 'Listing', buyerFee: 'Buyer fee', price: 'Price', lotCount: 'Lots', lotLabel: 'Lot', lots: 'Lots', buyAmount: 'You buy',
};
