import { beforeAll, describe, expect, it } from 'vitest';
import { loadLocale, translateMessage } from '../src/i18n';

describe('quantity-aware translations', () => {
  beforeAll(async () => {
    await Promise.all([loadLocale('en'), loadLocale('zh-CN')]);
  });

  it('uses singular English lot copy when count is one', () => {
    expect(translateMessage('en', 'market.cancelRemaining', { count: 1, amount: '10,000' }))
      .toBe('1 lot · 10,000 ZSAT available to cancel');
    expect(translateMessage('en', 'market.listingLotCount', { count: 1 })).toBe('1 lot');
    expect(translateMessage('en', 'market.cancelSelected', { count: 1 })).toBe('Cancel 1 lot');
  });

  it('uses plural English lot copy when count is two', () => {
    expect(translateMessage('en', 'market.cancelRemaining', { count: 2, amount: '20,000' }))
      .toBe('2 lots · 20,000 ZSAT available to cancel');
    expect(translateMessage('en', 'market.listingLotCount', { count: 2 })).toBe('2 lots');
    expect(translateMessage('en', 'market.cancelSelected', { count: 2 })).toBe('Cancel 2 lots');
  });

  it('keeps Chinese copy for one and two lots', () => {
    expect(translateMessage('zh-CN', 'market.cancelRemaining', { count: 1, amount: '10,000' }))
      .toBe('剩余可撤 1 包 · 10,000 ZSAT');
    expect(translateMessage('zh-CN', 'market.cancelRemaining', { count: 2, amount: '20,000' }))
      .toBe('剩余可撤 2 包 · 20,000 ZSAT');
    expect(translateMessage('zh-CN', 'market.listingLotCount', { count: 1 })).toBe('1 包');
    expect(translateMessage('zh-CN', 'market.cancelSelected', { count: 1 })).toBe('撤销 1 包');
  });
});
