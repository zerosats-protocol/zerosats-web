import { describe, expect, it } from 'vitest';
import { fundingOutputError, splitCarrierFunding } from '../src/wallet/node-transaction-shared';
import { selectRevealFundingOutput } from '../src/wallet/proof-reveal-change';
import { mintStartHeight } from '../src/node/network-params';

const statusView = { height: 4_194_302, config: { market: { carrier_commit_sats: 50_000 } } };

function utxo(txid: string, amountSats: string, confirmedHeight?: number) {
  const scriptHex = `5120${'11'.repeat(32)}`;
  return { txid: txid.repeat(64), index: 0, scriptHex, amountSats, witnessUtxo: { scriptHex, amountSats },
    address: 'a', confirmedHeight };
}

describe('carrier funding choice', () => {
  it('reports wallet output count and total without an address', () => {
    const error = fundingOutputError('FUNDING_OUTPUTS_NEEDED', 'two outputs required', [
      utxo('a', '9000'), utxo('b', '12000'),
    ]);
    expect(error.detail).toBe('Wallet UTXOs: 2; total: 21000 sats');
    expect(error.detail).not.toContain('address');
  });

  it('reports an empty wallet before checking carrier height', () => {
    expect(() => splitCarrierFunding([], statusView, 2, []))
      .toThrow(expect.objectContaining({ code: 'FUNDING_OUTPUTS_EMPTY',
        detail: 'Wallet UTXOs: 0; total: 0 sats' }));
  });
  it('takes the smallest output that covers the carrier commit and its fee, and funds with the rest', () => {
    // At 2 sat/vB the carrier needs 50,000 + 2 × 200 = 50,400 sats.
    const outputs = [utxo('a', '20000'), utxo('b', '50399'), utxo('c', '50400'), utxo('d', '4000000')];
    const { carrier, funding } = splitCarrierFunding(outputs, statusView, 2, []);
    expect(carrier.amountSats).toBe('50400');
    expect(funding.map((output) => output.amountSats)).toEqual(['20000', '50399', '4000000']);
  });

  it('sizes a chain of commits for every carrier and fee, plus one dust output for the last change', () => {
    // Two chained commits at 1 sat/vB: 2 x (50,000 + 200) + 546 = 100,946 sats (validator prepareReferrerRegistrations).
    const outputs = [utxo('a', '100945'), utxo('b', '100946'), utxo('c', '300000')];
    const { carrier } = splitCarrierFunding(outputs, statusView, 1, [], 2);
    expect(carrier.amountSats).toBe('100946');
    expect(() => splitCarrierFunding([utxo('a', '100945')], statusView, 1, [], 2))
      .toThrow(expect.objectContaining({ code: 'FUNDING_OUTPUT_TOO_SMALL', minimumSats: '100946' }));
    // A single registration through the batch call also keeps the dust margin: 50,200 + 546.
    expect(splitCarrierFunding([utxo('a', '50746')], statusView, 1, [], 1).carrier.amountSats).toBe('50746');
    expect(() => splitCarrierFunding([utxo('a', '50745')], statusView, 1, [], 1))
      .toThrow(expect.objectContaining({ code: 'FUNDING_OUTPUT_TOO_SMALL', minimumSats: '50746' }));
    // Without a chain the carrier alone is sized, as before.
    expect(splitCarrierFunding([utxo('a', '50200')], statusView, 1, []).carrier.amountSats).toBe('50200');
  });

  // Next-version item 4: the balance is too small for the carrier, which is not a height problem.
  it('asks for a larger wallet output when none covers the carrier, naming the sats it needs', () => {
    expect(() => splitCarrierFunding([utxo('a', '30000')], statusView, 1, []))
      .toThrow(expect.objectContaining({ code: 'FUNDING_OUTPUT_TOO_SMALL', minimumSats: '50200' }));
  });

  it('allows the only output to fund the carrier with no separate reveal funding', () => {
    const result = splitCarrierFunding([utxo('a', '50400')], statusView, 2, []);
    expect(result.carrier.amountSats).toBe('50400');
    expect(result.funding).toEqual([]);
  });

  it('uses an output without a height and supplies the node status height', () => {
    const output = { ...utxo('a', '50400'), confirmedHeight: undefined };
    const result = splitCarrierFunding([output], statusView, 2, []);

    expect(result.carrier.amountSats).toBe('50400');
    expect(result.carrier.confirmedHeight).toBe(statusView.height);
  });

  it('rejects when node height is before the start height', () => {
    const startHeight = mintStartHeight();
    if (startHeight === null) throw new Error('active network must define the MINT start height');
    const beforeStartView = { ...statusView, height: startHeight - 1 };

    expect(() => splitCarrierFunding([utxo('a', '50400')], beforeStartView, 2, []))
      .toThrow(expect.objectContaining({ code: 'CARRIER_CONFIRMATION_HEIGHT_REQUIRED' }));
  });

  it('rejects a carrier amount that does not cover the carrier and fee', () => {
    expect(() => splitCarrierFunding([utxo('a', '50399')], statusView, 2, []))
      .toThrow(expect.objectContaining({ code: 'FUNDING_OUTPUT_TOO_SMALL', minimumSats: '50400' }));
  });

  it('prefers a confirmed output to a smaller unknown output', () => {
    const unknown = utxo('a', '50400');
    const confirmed = utxo('b', '70000', mintStartHeight()!);
    const result = splitCarrierFunding([unknown, confirmed], statusView, 2, []);

    expect(result.carrier.amountSats).toBe('70000');
    expect(result.carrier.confirmedHeight).toBe(statusView.height);
  });

  it('uses placeholder height only when no confirmed output is available', () => {
    const placeholder = utxo('a', '50400', 4_194_303);
    const confirmed = utxo('b', '60000', mintStartHeight()!);
    const confirmedResult = splitCarrierFunding([placeholder, confirmed], statusView, 2, []);
    expect(confirmedResult.carrier.amountSats).toBe('60000');

    const placeholderResult = splitCarrierFunding([placeholder], statusView, 2, []);
    expect(placeholderResult.carrier.txid).toBe(placeholder.txid);
    expect(placeholderResult.carrier.confirmedHeight).toBe(statusView.height);
  });

  it('rejects an invalid or too-low node height', () => {
    const startHeight = mintStartHeight()!;
    const output = utxo('a', '80000');
    const currentStatusView = { ...statusView, height: startHeight - 1 };

    expect(() => splitCarrierFunding([output], currentStatusView, 2, []))
      .toThrow(expect.objectContaining({ code: 'CARRIER_CONFIRMATION_HEIGHT_REQUIRED' }));
    expect(() => splitCarrierFunding([output], { ...statusView, height: -1 }, 2, []))
      .toThrow(expect.objectContaining({ code: 'CARRIER_CONFIRMATION_HEIGHT_REQUIRED' }));
  });

  it('selects one reveal funding output with a proof-bound nondust change output', () => {
    const config = { market: { carrier_commit_sats: 1_000 }, transfer: { anchor_sats: 1_000 } };
    const outputs = [utxo('a', '1100'), utxo('b', '2000'), utxo('c', '5000')];
    const carrierFunding = splitCarrierFunding(outputs, { ...statusView, config }, 2, []);
    const selected = selectRevealFundingOutput(config, carrierFunding.funding, 2);

    expect(carrierFunding.carrier.amountSats).toBe('2000');
    expect(selected).toEqual({
      fundingUtxo: outputs[2],
      changeOutput: { sats: 4104, scriptHex: outputs[2].scriptHex },
    });
  });

  it('excludes anchors from this wallet open listings but keeps closed and other sellers outputs eligible', () => {
    const ownTxid = 'a'.repeat(64);
    const otherTxid = 'b'.repeat(64);
    const openAnchor = utxo('c', '50400');
    openAnchor.txid = 'd'.repeat(64);
    const closedAnchor = utxo('e', '50401');
    closedAnchor.txid = 'f'.repeat(64);
    const otherSellerAnchor = utxo('1', '50402');
    otherSellerAnchor.txid = '2'.repeat(64);
    const statusWithAnchors = {
      ...statusView,
      market: { listings: [
        { id: ownTxid, lots: [
          { status: 'open', anchorOutpoint: { txid: openAnchor.txid, vout: 0 } },
          { status: 'filled', anchorOutpoint: { txid: closedAnchor.txid, vout: 0 } },
        ] },
        { id: otherTxid, lots: [
          { status: 'open', anchorOutpoint: { txid: otherSellerAnchor.txid, vout: 0 } },
        ] },
      ] },
    };

    const result = splitCarrierFunding(
      [openAnchor, closedAnchor, otherSellerAnchor], statusWithAnchors, 2, [{ listingTxid: ownTxid }],
    );

    expect(result.carrier.txid).toBe(closedAnchor.txid);
    expect(result.funding.map((output) => output.txid)).toEqual([otherSellerAnchor.txid]);
  });
});
