import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PRICE_EVAL_INTERVAL_BLOCKS } from 'zerosats-validator/consensus/params';
import { validateResponse } from '../src/api/node-response-validation';
import { MAX_PRICE_RECORDS, PRICE_RECORD_MARGIN, maxPriceRecords } from '../src/api/node-market-price-validation';

// The /market/price answer the regtest node gave at block 16413 in the rule upgrade E2E (run 5, 2026-11-26): the
// market opened at 13248, so priceHistory had 529 entries (the opening, then one per evaluation every 6 blocks) and
// the page's old cap of 500 turned listing off.
const RECORDED = JSON.parse(readFileSync(new URL('./fixtures/market-price-regtest-16413.json', import.meta.url),
  'utf8')) as { height: number; priceHistory: Array<{ height: number; price: number }>;
    priceEvents: Array<{ height: number }> };

// A node's answer at `height` for a market that opened at `openHeight`, with every entry the validator writes.
function priceView(openHeight: number, height: number) {
  const priceHistory = [{ height: openHeight, price: 10 }];
  const firstEvaluation = Math.ceil(openHeight / PRICE_EVAL_INTERVAL_BLOCKS) * PRICE_EVAL_INTERVAL_BLOCKS;
  for (let at = firstEvaluation; at <= height; at += PRICE_EVAL_INTERVAL_BLOCKS) {
    priceHistory.push({ height: at, price: 10 });
  }
  return { height, currentPrice: 10, resetHeight: openHeight, nextEvaluationHeight: height + 1,
    timeoutPriceDropHeight: null, priceDownTicksRemaining: 6, nextPriceDownAllowedHeight: height,
    openLotAtomicByPrice: {}, burnBpsAtPrice: {}, priceHistory,
    priceEvents: [{ height: openHeight, from: null, to: 10, trigger: 'market_open_last_mint_stage' }] };
}

const invalid = (value: unknown) => expect(() => validateResponse('/market/price', value))
  .toThrow(expect.objectContaining({ code: 'INVALID_RESPONSE' }));

describe('/market/price history lengths follow the chain', () => {
  it('accepts the recorded answer with 529 history entries', () => {
    expect(RECORDED.priceHistory).toHaveLength(529);
    const checked = validateResponse('/market/price', RECORDED) as typeof RECORDED;
    expect(checked.priceHistory).toHaveLength(529);
    expect(checked.priceEvents).toEqual(RECORDED.priceEvents);
  });

  it('bounds the entries by the evaluations from the first one to the response height', () => {
    // 13248 to 16413: the opening plus evaluations at 13248, 13254, ..., 16410.
    expect(maxPriceRecords(13248, 16413)).toBe(529 + PRICE_RECORD_MARGIN);
    expect(maxPriceRecords(331304, 332568)).toBe(1 + 211 + PRICE_RECORD_MARGIN);
    expect(maxPriceRecords(100, 100)).toBe(1 + PRICE_RECORD_MARGIN);
    expect(maxPriceRecords(0, 10 ** 9)).toBe(MAX_PRICE_RECORDS);
  });

  // Validator session, 2c1cf1774: when the opening block is itself an evaluation height (a multiple of 6), the
  // opening and that block's evaluation both write priceHistory at the same height. The count is still the opening
  // plus one per evaluation height, and equal heights are in order.
  it('accepts two history entries at an opening height that is also an evaluation height', () => {
    const view = priceView(13248, 13260);
    expect(13248 % PRICE_EVAL_INTERVAL_BLOCKS).toBe(0);
    expect(view.priceHistory.map((entry) => entry.height)).toEqual([13248, 13248, 13254, 13260]);
    expect(view.priceHistory).toHaveLength(maxPriceRecords(13248, 13260) - PRICE_RECORD_MARGIN);
    expect(() => validateResponse('/market/price', view)).not.toThrow();
    // An opening off an evaluation height has no such pair.
    expect(priceView(13250, 13260).priceHistory.map((entry) => entry.height)).toEqual([13250, 13254, 13260]);
  });

  it('accepts a market years old, far past 500 entries', () => {
    const view = priceView(331304, 331304 + 144 * 365 * 3);
    expect(view.priceHistory.length).toBeGreaterThan(26_000);
    expect(() => validateResponse('/market/price', view)).not.toThrow();
  });

  it('rejects more entries than the evaluations since the first allow', () => {
    const view = priceView(13248, 16413);
    const extra = Array.from({ length: PRICE_RECORD_MARGIN + 1 }, () => ({ height: 16413, price: 10 }));
    expect(() => validateResponse('/market/price', { ...view, priceHistory: [...view.priceHistory,
      ...extra.slice(0, PRICE_RECORD_MARGIN)] })).not.toThrow();
    invalid({ ...view, priceHistory: [...view.priceHistory, ...extra] });
    invalid({ ...view, priceEvents: Array.from({ length: 4 }, () => view.priceEvents[0])
      .map((event) => ({ ...event, height: 16413 })) });
  });

  it('rejects entries out of height order or past the response height', () => {
    const view = priceView(13248, 16413);
    const swapped = [...view.priceHistory];
    [swapped[3], swapped[4]] = [swapped[4], swapped[3]];
    invalid({ ...view, priceHistory: swapped });
    invalid({ ...view, priceHistory: [...view.priceHistory.slice(0, -1), { height: 16414, price: 10 }] });
    invalid({ ...view, priceEvents: [{ height: 16414, from: 10, to: 9, trigger: '36_block_no_buyer_timeout' }] });
    invalid({ ...view, priceEvents: [view.priceEvents[0], { height: 13247, from: 10, to: 9, trigger: 'x' }] });
  });

  it('rejects a list longer than the hard cap whatever height the node claims', () => {
    const view = priceView(0, 0);
    invalid({ ...view, height: 10 ** 9,
      priceHistory: Array.from({ length: MAX_PRICE_RECORDS + 1 }, (_, index) => ({ height: index, price: 10 })) });
  });
});
