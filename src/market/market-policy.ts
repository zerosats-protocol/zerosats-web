import { quoteMarketBuyWithBigIntSats } from '../validator/market-buy-quote';
import {
  ANCHOR_REFUND_SATS_PER_SHARE,
  BUYER_FIXED_FEE_SATS,
  GENESIS_RULE_VERSION,
  MARKET_DUST_THRESHOLD_SATS,
  NODE_FEE_BPS,
  REFERRER_FEE_BPS,
  SELLER_PAYOUT_BPS,
} from 'zerosats-validator/consensus/params';

export function getValidatorMarketBuyQuote(input: {
  // Gross price of each selected lot, in the order of the lots.
  lotGrossSats: readonly bigint[];
  hasReferrer: boolean;
}) {
  const rules = {
    version: GENESIS_RULE_VERSION,
    sellerPayoutBps: SELLER_PAYOUT_BPS,
    referrerFeeBps: REFERRER_FEE_BPS,
    nodeFeeBps: NODE_FEE_BPS,
    fixedNodeFeeSats: BUYER_FIXED_FEE_SATS,
    anchorRefundSats: ANCHOR_REFUND_SATS_PER_SHARE,
    dustThresholdSats: MARKET_DUST_THRESHOLD_SATS,
  };

  return quoteMarketBuyWithBigIntSats({
    grossSats: input.lotGrossSats.reduce((sum, lot) => sum + lot, 0n),
    lotGrossSats: input.lotGrossSats,
    hasReferrer: input.hasReferrer,
    rules,
  });
}

