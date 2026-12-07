import { describe, expect, it } from 'vitest';
import { getMessage, loadLocale, type Locale } from '../src/i18n';
import { summaryCancelKey } from '../src/components/TransactionSummaryDialog';

const LOCALES: Locale[] = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'];

describe('the cancel button of the summary before signing', () => {
  it('reads "Cancel quote" while a relay quote is shown, including once it has run out', async () => {
    await Promise.all(LOCALES.map((locale) => loadLocale(locale)));
    expect(summaryCancelKey(30)).toBe('transaction.cancelQuote');
    expect(summaryCancelKey(0)).toBe('transaction.cancelQuote');
    expect(Object.fromEntries(LOCALES.map((locale) => [locale, getMessage(locale, summaryCancelKey(30))]))).toEqual({
      en: 'Cancel quote', 'zh-CN': '取消报价', 'zh-TW': '取消報價', ja: '見積もりをキャンセル', ko: '견적 취소',
      vi: 'Hủy báo giá',
    });
  });

  it('keeps "Back" on a summary without a relay quote', async () => {
    await loadLocale('zh-CN');
    expect(summaryCancelKey(null)).toBe('transaction.back');
    expect(getMessage('en', summaryCancelKey(null))).toBe('Back');
    expect(getMessage('zh-CN', summaryCancelKey(null))).toBe('返回');
  });
});
