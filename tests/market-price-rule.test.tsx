import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import {
  MAX_PRICE_DOWN_TICKS_PER_WINDOW, MIN_BUY_TOTAL_SATS, PRICE_DOWN_WINDOW_BLOCKS, PRICE_EVAL_INTERVAL_BLOCKS,
  PRICE_MIN_SALES_FOR_ADJUSTMENT, PRICE_NO_BUYER_TIMEOUT_BLOCKS,
} from 'zerosats-validator/consensus/params';
import { getMessage, loadLocale } from '../src/i18n';
import { MarketPriceRule } from '../src/pages/MarketPriceRule';

// Signet 12-08: the market page says the reference price is not the last trade, and when it moves, with the
// consensus numbers.
describe('the reference price rule on the market page', () => {
  it('passes the consensus parameters to its copy', () => {
    const calls: Array<[string, Record<string, unknown> | undefined]> = [];
    const t = (key: string, values?: Record<string, unknown>) => {
      calls.push([key, values]);
      return key;
    };
    const rule = MarketPriceRule({ t, locale: 'en' }) as VNode;
    expect(rule.type).toBe('details');
    const values = { interval: String(PRICE_EVAL_INTERVAL_BLOCKS), sales: String(PRICE_MIN_SALES_FOR_ADJUSTMENT),
      minSats: MIN_BUY_TOTAL_SATS.toLocaleString('en'), timeout: String(PRICE_NO_BUYER_TIMEOUT_BLOCKS),
      window: String(PRICE_DOWN_WINDOW_BLOCKS), maxTicks: String(MAX_PRICE_DOWN_TICKS_PER_WINDOW) };
    expect(calls).toEqual([['market.priceRule.summary', undefined], ['market.priceRule.notLastTrade', values],
      ['market.priceRule.up', values], ['market.priceRule.down', values], ['market.priceRule.limit', values]]);
  });

  it('says in English and Chinese that it is not the last trade price', async () => {
    await loadLocale('zh-CN' as never);
    expect(getMessage('en', 'market.priceRule.notLastTrade')).toContain('not the price of the last trade');
    expect(getMessage('zh-CN', 'market.priceRule.notLastTrade')).toContain('不是最近一笔成交的价格');
    expect(getMessage('en', 'market.priceRule.up')).toContain('median weighted by sats paid');
    expect(getMessage('zh-CN', 'market.priceRule.up')).toContain('按成交金额加权的中位价');
    expect(getMessage('en', 'market.priceRule.down')).toContain('when the earliest lot at the reference price is bought');
    expect(getMessage('zh-CN', 'market.priceRule.down')).toContain('参考价上最早的那个包被买走时重新开始');
    for (const key of ['notLastTrade', 'up', 'down', 'limit']) {
      for (const locale of ['en', 'zh-CN']) {
        expect(getMessage(locale, `market.priceRule.${key}`)).not.toMatch(/\b(6|3|36|144|12,500)\b/u);
      }
    }
  });
});
