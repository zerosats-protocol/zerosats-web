import { describe, expect, it } from 'vitest';
import { getMessage, loadLocale, type Locale } from '../src/i18n';
import { marketActionReadiness } from '../src/market/market-action-readiness';

// CTO, 2026-11-25: on the live signet site (a nodes build) the market said "Market transactions are available in the
// example mode only." while the price loaded, and cancelling was impossible until it arrived.
const nodesBuild = { transactionsSupported: true, marketOpen: true, priceErrorCode: null, ownListingsLoading: false };

describe('what the market page lets a user send', () => {
  it('on a nodes build, says it is reading the price, never that trading is for the example mode only', () => {
    expect(marketActionReadiness({ ...nodesBuild, currentPrice: null })).toEqual({
      submitAvailable: false, cancelAvailable: true, noteKey: 'market.priceLoading',
    });
    expect(marketActionReadiness({ ...nodesBuild, currentPrice: 15 })).toEqual({
      submitAvailable: true, cancelAvailable: true, noteKey: null,
    });
  });

  it('says nothing more when the price read failed or the market is closed: the page already shows why', () => {
    expect(marketActionReadiness({ ...nodesBuild, currentPrice: null, priceErrorCode: 'MARKET_PRICE_READ_FAILED' })
      .noteKey).toBeNull();
    expect(marketActionReadiness({ ...nodesBuild, currentPrice: null, marketOpen: false }).noteKey).toBeNull();
  });

  it('lets a seller cancel once their listings have loaded, whatever the price', () => {
    expect(marketActionReadiness({ ...nodesBuild, currentPrice: null, ownListingsLoading: true }).cancelAvailable)
      .toBe(false);
    expect(marketActionReadiness({ ...nodesBuild, currentPrice: null, ownListingsLoading: false }).cancelAvailable)
      .toBe(true);
  });

  it('says trading is for the example mode only on a build without market transactions', () => {
    expect(marketActionReadiness({ ...nodesBuild, transactionsSupported: false, currentPrice: 15 })).toEqual({
      submitAvailable: false, cancelAvailable: false, noteKey: 'market.demoOnlyAction',
    });
  });

  it('has the reading-the-price note in every language', async () => {
    const expected: Record<Locale, string> = {
      en: 'Reading the market price. Listing and buying are available once it arrives.',
      'zh-CN': '正在读取市场价格，读到后即可挂单和买入。',
      'zh-TW': '正在讀取市場價格，讀到後即可掛單和買入。',
      ja: '市場価格を読み込んでいます。読み込みが終わると出品と購入ができます。',
      ko: '시장 가격을 읽는 중입니다. 가격을 읽으면 등록과 구매를 할 수 있습니다.',
      vi: 'Đang đọc giá thị trường. Khi có giá, bạn có thể đăng bán và mua.',
    };
    for (const locale of Object.keys(expected) as Locale[]) {
      await loadLocale(locale);
      expect(getMessage(locale, 'market.priceLoading')).toBe(expected[locale]);
    }
  });
});
