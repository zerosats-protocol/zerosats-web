import { requiredVouchers } from 'zerosats-validator/consensus/params';
import { isRelayQuoteId } from '../api/relay-identifiers';

// M1 (Fable, full privacy): a node may not quote an arbitrary fee. The quoted rate stays within twice the wallet's
// own estimate or the estimate plus 5 sat/vB, whichever is higher; the size stays within a TRANSFER's commit and
// reveal; and the voucher count is exactly what the consensus formula gives for that size and rate.
export const RELAY_QUOTE_MAX_TOTAL_VSIZE = 4_000;
export const RELAY_QUOTE_FEE_RATE_SLACK_SAT_PER_VB = 5;

// M2: an expired quote is refreshed automatically once per transaction; after that the holder submits again.
export const MAX_AUTOMATIC_QUOTE_REFRESHES = 1;

export function canRefreshQuoteAutomatically(refreshesDone: number): boolean {
  return refreshesDone < MAX_AUTOMATIC_QUOTE_REFRESHES;
}

export function maxRelayQuoteFeeRate(localFeeRateSatPerVb: number): number {
  return Math.max(2 * localFeeRateSatPerVb, localFeeRateSatPerVb + RELAY_QUOTE_FEE_RATE_SLACK_SAT_PER_VB);
}

export function relayQuoteRemainingSeconds(expiresAt: number, nowMs: number): number {
  if (!Number.isSafeInteger(expiresAt) || !Number.isSafeInteger(nowMs) || expiresAt < 0) {
    throw Object.assign(new Error('invalid relay quote expiry'), { code: 'RELAY_QUOTE_INVALID' });
  }
  return Math.max(0, Math.ceil((expiresAt - nowMs) / 1000));
}

export function relayQuoteExpired(expiresAt: number, nowMs: number): boolean {
  return relayQuoteRemainingSeconds(expiresAt, nowMs) === 0;
}

export function relayVoucherShortfall(requiredVouchers: string, availableVouchers: bigint): bigint {
  if (!/^[1-9][0-9]*$/.test(requiredVouchers) || requiredVouchers.length > 20 || availableVouchers < 0n) {
    throw Object.assign(new Error('invalid relay voucher count'), { code: 'RELAY_QUOTE_INVALID' });
  }
  const difference = BigInt(requiredVouchers) - availableVouchers;
  return difference > 0n ? difference : 0n;
}

export function validateTransferRelayQuote(quote: unknown, localFeeRateSatPerVb: number): void {
  if (typeof quote !== 'object' || quote === null || Array.isArray(quote)) throw invalidQuote();
  const value = quote as Record<string, unknown>;
  if (value.operation !== 'TRANSFER' || !isRelayQuoteId(value.quoteId)
    || typeof value.requiredVouchers !== 'string'
    || !/^[1-9][0-9]{0,19}$/.test(value.requiredVouchers)
    || !Number.isSafeInteger(value.expiresAt) || Number(value.expiresAt) < 0
    || typeof value.nodePayoutScriptHex !== 'string'
    || !/^(?:[0-9a-f]{2}){2,40}$/.test(value.nodePayoutScriptHex)) throw invalidQuote();
  if (!Array.isArray(value.nullifiers) || value.nullifiers.length < 1 || value.nullifiers.length > 2
    || !value.nullifiers.every((item) => typeof item === 'string' && /^[0-9]{1,80}$/.test(item))) {
    throw invalidQuote();
  }
  if (!Number.isSafeInteger(localFeeRateSatPerVb) || localFeeRateSatPerVb < 1
    || typeof value.feeRateSatPerVb !== 'string' || !/^[0-9]{1,7}(\.[0-9]{1,8})?$/.test(value.feeRateSatPerVb)
    || !(Number(value.feeRateSatPerVb) > 0)
    || Number(value.feeRateSatPerVb) > maxRelayQuoteFeeRate(localFeeRateSatPerVb)
    || !Number.isSafeInteger(value.totalVsize) || Number(value.totalVsize) < 1
    || Number(value.totalVsize) > RELAY_QUOTE_MAX_TOTAL_VSIZE
    || quotedVouchers(Number(value.totalVsize), value.feeRateSatPerVb) !== value.requiredVouchers) {
    throw invalidQuote();
  }
  const commit = value.commit as Record<string, unknown> | null;
  const reveal = value.reveal as Record<string, unknown> | null;
  if (!commit || !Array.isArray(commit.inputs) || commit.inputs.length > 64
    || !reveal || !Array.isArray(reveal.inputs) || reveal.inputs.length > 64) throw invalidQuote();
  if (!reveal || !Array.isArray(reveal.outputs) || reveal.outputs.length < 1 || reveal.outputs.length > 16) {
    throw invalidQuote();
  }
  if (!reveal.outputs.every((item) => typeof item === 'object' && item !== null
    && typeof item.scriptHex === 'string' && /^(?:[0-9a-f]{2}){1,5000}$/.test(item.scriptHex)
    && typeof item.amountSats === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(item.amountSats))) {
    throw invalidQuote();
  }
}

// The consensus voucher count for the quoted size and rate, or '' when the validator rejects the rate.
function quotedVouchers(totalVsize: number, feeRateSatPerVb: string): string {
  try {
    return requiredVouchers(totalVsize, Number(feeRateSatPerVb)).toString();
  } catch {
    return '';
  }
}

function invalidQuote(): Error & { code: string } {
  return Object.assign(new Error('node returned a malformed relay quote'), { code: 'RELAY_QUOTE_INVALID' });
}
