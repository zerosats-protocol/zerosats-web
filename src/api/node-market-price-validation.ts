import { PRICE_EVAL_INTERVAL_BLOCKS } from 'zerosats-validator/consensus/params';
import {
  DECIMAL_INTEGER_PATTERN,
  isRecord,
  isSafeIntegerAtLeast,
  pick,
  requireDecimal,
  requireRecord,
  throwInvalid,
} from './node-validation-helpers';

// /market/price returns the whole priceHistory and priceEvents. The validator (state/market-state.mjs,
// state/market-replay-implementation.mjs) writes one entry of each when the market opens and then at most one per
// price evaluation, at every height that is a multiple of PRICE_EVAL_INTERVAL_BLOCKS. Both lists grow with the chain
// (about 24 entries a day), so a fixed cap rejects a correct node sooner or later: the earlier cap of 500 was reached
// at regtest block 16413 (rule upgrade E2E, 2026-11-26) and would be on signet around block 334,300, turning listing
// off. The bound follows from the heights instead: from the first entry to the response height, one entry at the
// opening plus one per evaluation height, with a little room. A hard cap still stops a node that claims an absurd
// height from handing the page an unbounded list.
export const PRICE_RECORD_MARGIN = 2;
// About eleven years at one entry per evaluation.
export const MAX_PRICE_RECORDS = 100_000;

export function maxPriceRecords(firstHeight: number, responseHeight: number): number {
  const evaluations = Math.floor(responseHeight / PRICE_EVAL_INTERVAL_BLOCKS)
    - Math.floor((firstHeight - 1) / PRICE_EVAL_INTERVAL_BLOCKS);
  return Math.min(MAX_PRICE_RECORDS, 1 + Math.max(0, evaluations) + PRICE_RECORD_MARGIN);
}

// The length and order of priceHistory or priceEvents: heights never go down and none is past the response height.
function requirePriceRecordHeights(records: readonly unknown[], responseHeight: number, field: string) {
  if (records.length > MAX_PRICE_RECORDS) throwInvalid(field, `has more than ${MAX_PRICE_RECORDS} entries`);
  let previous = -1;
  records.forEach((record, index) => {
    const height = isRecord(record) ? record.height : undefined;
    if (!isSafeIntegerAtLeast(height)) throwInvalid(`${field}[${index}]`, 'has an invalid height');
    if (height < previous) throwInvalid(`${field}[${index}]`, 'is earlier than the entry before it');
    if (height > responseHeight) throwInvalid(`${field}[${index}]`, 'is later than the response height');
    previous = height;
  });
  if (records.length === 0) return;
  const limit = maxPriceRecords((records[0] as { height: number }).height, responseHeight);
  if (records.length > limit) throwInvalid(field, `has more entries than price evaluations allow (${limit})`);
}

function validatePriceHistory(values: unknown[]) {
  return values.map((item, index) => {
    const field = `market.price.priceHistory[${index}]`;
    const history = requireRecord(item, field);
    if (!isSafeIntegerAtLeast(history.height) || !isSafeIntegerAtLeast(history.price)) {
      throwInvalid(field, 'has invalid height or price');
    }
    return pick(history, ['height', 'price']);
  });
}

function validatePriceEvents(values: unknown[]) {
  return values.map((item, index) => {
    const field = `market.price.priceEvents[${index}]`;
    const event = requireRecord(item, field);
    if (!isSafeIntegerAtLeast(event.height) || !(event.from === null || isSafeIntegerAtLeast(event.from))
      || !isSafeIntegerAtLeast(event.to) || typeof event.trigger !== 'string') {
      throwInvalid(field, 'has invalid height, from, to, or trigger');
    }
    return pick(event, ['height', 'from', 'to', 'trigger']);
  });
}

export function validateMarketPrice(value: unknown) {
  if (value === null) return null;
  const row = requireRecord(value, 'market price');
  if (!isSafeIntegerAtLeast(row.height) || !(row.currentPrice === null || isSafeIntegerAtLeast(row.currentPrice))
    || !(row.resetHeight === null || isSafeIntegerAtLeast(row.resetHeight))
    || !isSafeIntegerAtLeast(row.nextEvaluationHeight)
    || !isSafeIntegerAtLeast(row.priceDownTicksRemaining)
    || !isSafeIntegerAtLeast(row.nextPriceDownAllowedHeight)
    || !(row.timeoutPriceDropHeight === null || isSafeIntegerAtLeast(row.timeoutPriceDropHeight))
    || !isRecord(row.openLotAtomicByPrice) || !isRecord(row.burnBpsAtPrice)
    || !Array.isArray(row.priceHistory) || !Array.isArray(row.priceEvents)) {
    throwInvalid('market.price', 'has invalid price fields or maps');
  }
  requirePriceRecordHeights(row.priceHistory, row.height, 'market.price.priceHistory');
  requirePriceRecordHeights(row.priceEvents, row.height, 'market.price.priceEvents');
  Object.entries(row.openLotAtomicByPrice).forEach(([price, value]) => {
    if (!DECIMAL_INTEGER_PATTERN.test(price)) throwInvalid(`market.price.openLotAtomicByPrice.${price}`, 'is invalid');
    requireDecimal(value, `market.price.openLotAtomicByPrice.${price}`);
  });
  Object.entries(row.burnBpsAtPrice).forEach(([price, burnBps]) => {
    if (!DECIMAL_INTEGER_PATTERN.test(price)) {
      throwInvalid(`market.price.burnBpsAtPrice.${price}`, 'has an invalid key');
    }
    if (!isSafeIntegerAtLeast(burnBps)) throwInvalid(`market.price.burnBpsAtPrice.${price}`, 'must be nonnegative');
  });
  const priceHistory = validatePriceHistory(row.priceHistory);
  const priceEvents = validatePriceEvents(row.priceEvents);
  return pick({ ...row, priceHistory, priceEvents }, ['height', 'currentPrice', 'resetHeight', 'nextEvaluationHeight',
    'timeoutPriceDropHeight', 'priceDownTicksRemaining', 'nextPriceDownAllowedHeight', 'openLotAtomicByPrice',
    'burnBpsAtPrice', 'priceHistory', 'priceEvents']);
}
