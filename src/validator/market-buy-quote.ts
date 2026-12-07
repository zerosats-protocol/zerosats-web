import {
  quoteMarketBuy,
} from 'zerosats-validator/consensus/browser';

type MarketBuyQuote = ReturnType<typeof quoteMarketBuy>;
type MarketRuleSnapshot = Parameters<typeof quoteMarketBuy>[0]['rules'];

export type BigIntMarketBuyQuote = Omit<MarketBuyQuote,
  | 'sellerSats'
  | 'referrerSats'
  | 'noReferrerSats'
  | 'nodeSats'
  | 'fixedNodeFeeSats'
  | 'anchorRefunds'
  | 'mergedReferralDustSats'
  | 'outputs'
> & {
  readonly sellerSats: bigint;
  readonly referrerSats: bigint;
  readonly noReferrerSats: bigint;
  readonly nodeSats: bigint;
  readonly fixedNodeFeeSats: bigint;
  readonly anchorRefunds: readonly bigint[];
  readonly mergedReferralDustSats: bigint;
  readonly outputs: readonly {
    readonly role: string;
    readonly index?: number;
    readonly sats: bigint;
  }[];
};

function safeSatsToBigInt(value: number, field: string): bigint {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`Validator market quote ${field} must be a non-negative safe integer.`);
  }
  return BigInt(value);
}

export function convertMarketBuyQuoteSats(quote: MarketBuyQuote): BigIntMarketBuyQuote {
  return {
    ...quote,
    sellerSats: safeSatsToBigInt(quote.sellerSats, 'sellerSats'),
    referrerSats: safeSatsToBigInt(quote.referrerSats, 'referrerSats'),
    noReferrerSats: safeSatsToBigInt(quote.noReferrerSats, 'noReferrerSats'),
    nodeSats: safeSatsToBigInt(quote.nodeSats, 'nodeSats'),
    fixedNodeFeeSats: safeSatsToBigInt(quote.fixedNodeFeeSats, 'fixedNodeFeeSats'),
    anchorRefunds: quote.anchorRefunds.map((amount, index) =>
      safeSatsToBigInt(amount, `anchorRefunds[${index}]`)),
    mergedReferralDustSats: safeSatsToBigInt(
      quote.mergedReferralDustSats,
      'mergedReferralDustSats',
    ),
    outputs: quote.outputs.map((output, index) => ({
      ...output,
      sats: safeSatsToBigInt(output.sats, `outputs[${index}].sats`),
    })),
  };
}

export function quoteMarketBuyWithBigIntSats(input: {
  readonly grossSats: bigint;
  // Gross price of each selected lot: market fees are per lot (validator dabe7b61d) and a multi-lot quote requires
  // it.
  readonly lotGrossSats: readonly bigint[];
  readonly hasReferrer: boolean;
  readonly rules: MarketRuleSnapshot;
}): BigIntMarketBuyQuote {
  const params: Parameters<typeof quoteMarketBuy>[0] = {
    grossSats: input.grossSats,
    k: input.lotGrossSats.length,
    lotGrossSats: input.lotGrossSats,
    hasReferrer: input.hasReferrer,
    rules: input.rules,
  };
  const quote = quoteMarketBuy(params);
  return convertMarketBuyQuoteSats(quote);
}
