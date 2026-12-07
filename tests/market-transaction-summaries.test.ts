import { describe, expect, it } from 'vitest';
import { MIN_BUY_TOTAL_SATS } from 'zerosats-validator/consensus';
import { bitcoinAddressToScriptHex } from 'zerosats-validator/consensus/browser';
import { getValidatorMarketBuyQuote } from '../src/market/market-policy';
import {
  createBuySummary,
  createCancelSummary,
  createListingSummary,
  getBurnAmountAtomic,
  getLotGrossPricesSats,
} from '../src/market/transaction-summaries';

const copy = {
  seller: 'Seller proceeds',
  referrer: 'Referrer share',
  protocol: 'Protocol designated payout script',
  node: 'Listing node',
  anchor: 'Anchor refund',
  listing: 'Listing commitment',
  buyerFee: 'Buyer fixed fee',
  price: 'Price',
  lotCount: 'Lot count',
  lotLabel: 'Lot',
  buyAmount: 'You buy',
  lots: 'lots',
};

describe('validator-backed market transaction summaries', () => {
  it('merges a sub-dust referrer fee into the node fee using validator quote outputs', () => {
    const quote = getValidatorMarketBuyQuote({
      lotGrossSats: [10_000n],
      hasReferrer: true,
    });

    expect(quote.sellerSats).toBe(9_200n);
    expect(quote.referrerSats).toBe(0n);
    expect(quote.noReferrerSats).toBe(0n);
    expect(quote.nodeSats).toBe(800n);
    expect(quote.fixedNodeFeeSats).toBe(2_500n);
    expect(quote.anchorRefunds).toEqual([330n]);
    expect(quote.mergedReferralDustSats).toBe(500n);
    expect(quote.outputs.map((output) => [output.role, output.sats])).toEqual([
      ['seller', 9_200n],
      ['anchor_refund', 330n],
      ['node_fee', 800n],
      ['node_fixed_fee', 2_500n],
    ]);
  });

  it('passes each lot gross price for a multi-lot quote', () => {
    const quote = getValidatorMarketBuyQuote({ lotGrossSats: [10_000n, 30_000n], hasReferrer: false });
    expect(quote.anchorRefunds).toHaveLength(2);
    expect(quote.sellerSats + quote.nodeSats + quote.noReferrerSats).toBeLessThanOrEqual(40_000n);
  });

  it('rejects a market quote containing a non-safe sats value', async () => {
    const { convertMarketBuyQuoteSats } = await import('../src/validator/market-buy-quote');
    const quote = getValidatorMarketBuyQuote({
      lotGrossSats: [10_000n],
      hasReferrer: true,
    });
    const invalidQuote = {
      ...quote,
      sellerSats: Number.MAX_SAFE_INTEGER + 1,
    } as unknown as Parameters<typeof convertMarketBuyQuoteSats>[0];

    expect(() => convertMarketBuyQuoteSats(invalidQuote)).toThrowError(
      'Validator market quote sellerSats must be a non-negative safe integer.',
    );
  });

  it('sends the no-referrer share to the validator script destination', () => {
    const summary = createBuySummary({
      lots: [{ listingId: 'listing-1', lotIndex: 0, priceSats: '100000',
        valueAtomic: '1000000000000', unitPriceSats: 10 }],
      noReferrerPayoutScriptHex: '5120validator-script',
      noReferrerPayoutAddress: '',
      hasReferrer: false,
      networkFeeSats: 1_000n,
      copy,
    });

    expect('reasonCode' in summary).toBe(false);
    if ('reasonCode' in summary) return;
    expect(summary.outputs.map((output) => [
      output.purpose,
      output.destination,
      output.destinationKind,
      output.amount,
    ])).toEqual([
      ['Seller proceeds', 'Seller proceeds', 'label', 92_000n],
      ['Anchor refund 1', 'Anchor refund', 'label', 330n],
      ['Protocol designated payout script', '5120validator-script', 'script', 5_000n],
      ['Listing node', 'Listing node', 'label', 3_000n],
      ['Buyer fixed fee', 'Listing node', 'label', 2_500n],
    ]);
    expect(summary.networkFeeSats).toBe(1_000n);
    expect(summary.outputs[2].displayDestination).toBeUndefined();
  });

  it('shows the validator referrer share for a registered referrer BUY preview', () => {
    const payoutAddress = 'bcrt1pnc76necrfu5jjv786mmf60aj6ydxspr8tls8kdy0uue4naup3dsqrm5ccz';
    const payoutScriptHex = bitcoinAddressToScriptHex(payoutAddress, 'regtest');
    const summary = createBuySummary({
      lots: [{ listingId: 'listing-registered', lotIndex: 0, priceSats: '100000',
        valueAtomic: '1000000000000', unitPriceSats: 10 }],
      noReferrerPayoutScriptHex: '',
      hasReferrer: true,
      referrerPayoutScriptHex: payoutScriptHex,
      networkFeeSats: 1_000n,
      copy,
    });
    expect('reasonCode' in summary).toBe(false);
    if ('reasonCode' in summary) return;
    expect(summary.outputs.map(({ purpose, amount }) => [purpose, amount])).toContainEqual([
      'Referrer share',
      5_000n,
    ]);
    expect(summary.outputs[2]).toMatchObject({
      destination: payoutScriptHex,
      displayDestination: payoutAddress,
      destinationKind: 'script',
      amount: 5_000n,
    });
  });

  it('blocks a buy just below the validator minimum', () => {
    const summary = createBuySummary({
      lots: [{ listingId: 'listing-1', lotIndex: 0, priceSats: (MIN_BUY_TOTAL_SATS - 1n).toString(),
        valueAtomic: '1000000000000', unitPriceSats: 10 }],
      noReferrerPayoutScriptHex: '5120validator-script',
      hasReferrer: false,
      networkFeeSats: 1n,
      copy,
    });

    expect(summary).toEqual({ reasonCode: 'BUY_BELOW_MINIMUM' });
  });

  it('blocks a no-referrer buy with a specific reason when the script is empty', () => {
    const summary = createBuySummary({
      lots: [{ listingId: 'listing-1', lotIndex: 0, priceSats: MIN_BUY_TOTAL_SATS.toString(),
        valueAtomic: '1000000000000', unitPriceSats: 10 }],
      noReferrerPayoutScriptHex: '',
      hasReferrer: false,
      networkFeeSats: 1n,
      copy,
    });

    expect(summary).toEqual({ reasonCode: 'PROTOCOL_PAYOUT_SCRIPT_NOT_CONFIGURED' });
  });

  it('previews the ZSAT burn and anchor amount from passed validator values', () => {
    const summary = createListingSummary({
      lotsAtomic: [5_000_000_000n, 5_000_000_000n],
      privacyMode: 'semi',
      priceSatsPerZsat: 100n,
      anchorSats: 660n,
      networkFeeSats: 500n,
      voucherDebitCount: 0n,
      burnAtomic: 20_000_000_000n,
      lotGrossPricesSats: [5_000n, 5_000n],
      copy,
    });

    expect(summary.outputs[1]).toEqual({
      destination: 'Anchor refund',
      destinationKind: 'label',
      amount: 660n,
      unit: 'sats',
      purpose: 'Anchor refund',
    });
    expect(summary.burnAtomic).toBe(20_000_000_000n);
    expect(summary.details).toEqual([
      { label: 'Price', value: '100 sats/ZSAT' },
      { label: 'Lot count', value: '2 lots' },
      { label: 'Lot 1', value: '50 ZSAT · 5,000 sats' },
      { label: 'Lot 2', value: '50 ZSAT · 5,000 sats' },
    ]);
    expect(summary.marketLotsAtomic).toEqual([5_000_000_000n, 5_000_000_000n]);
    expect(summary.marketAmountAtomic).toBe(10_000_000_000n);
    expect(getLotGrossPricesSats([5_000_000_000n, 5_000_000_000n], 100)).toEqual([5_000n, 5_000n]);
    expect(getBurnAmountAtomic([100_000_000_000n, 100_000_000_000n], 100, 110)).toBe(18_180_000_000n);
  });

  it('marks listing destinations as labels', () => {
    const summary = createListingSummary({
      lotsAtomic: [10_000_000_000n],
      privacyMode: 'semi',
      priceSatsPerZsat: 100n,
      anchorSats: 330n,
      networkFeeSats: 500n,
      voucherDebitCount: 0n,
      burnAtomic: 0n,
      lotGrossPricesSats: [10_000n],
      copy,
    });

    expect(summary.outputs.map((output) => [output.destination, output.destinationKind])).toEqual([
      ['Listing commitment', 'label'],
      ['Anchor refund', 'label'],
    ]);
  });

  it('marks cancellation anchor refunds as labels', () => {
    const summary = createCancelSummary([{ listingTxid: 'listing-1', lotIndex: 0 }], 1n, 'Anchor refund');

    expect(summary.outputs).toEqual([{
      destination: 'Anchor refund',
      destinationKind: 'label',
      amount: 330n,
      unit: 'sats',
      purpose: 'Anchor refund',
    }]);
  });

  it('refunds the anchor amount for only two selected lots', () => {
    const selectedLots = [
      { listingTxid: 'a'.repeat(64), lotIndex: 1 },
      { listingTxid: 'b'.repeat(64), lotIndex: 0 },
    ];
    const summary = createCancelSummary(selectedLots, 1n, 'Anchor refund');
    expect(summary.marketCancelLots).toEqual(selectedLots);
    expect(summary.outputs[0].amount).toBe(660n);
    expect(summary.details).toEqual([
      { label: 'Anchor refund', value: `${'a'.repeat(64)}:1` },
      { label: 'Anchor refund', value: `${'b'.repeat(64)}:0` },
    ]);
  });
});

describe('P2A marker in a confirmation', () => {
  it('reads the amount from the node config and shows it for every wallet-funded transaction', async () => {
    const { p2aMarkerSatsFromConfig, walletFundsP2aMarker } = await import('../src/fees/p2a-marker');
    expect(p2aMarkerSatsFromConfig({ config: { market: { p2a_marker_sats: 240 } } })).toBe(240n);
    expect(p2aMarkerSatsFromConfig({ config: { mint: { p2a_marker_sats: 240 } } })).toBe(240n);
    expect(p2aMarkerSatsFromConfig({ config: {} })).toBeNull();
    expect(walletFundsP2aMarker({ networkFeePayer: 'wallet' })).toBe(true);
    expect(walletFundsP2aMarker({})).toBe(true);
    // A full-privacy relay is paid by the node.
    expect(walletFundsP2aMarker({ networkFeePayer: 'node' })).toBe(false);
  });
});
