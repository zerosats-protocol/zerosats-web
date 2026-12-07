import { describe, expect, it } from 'vitest';
import type { ComponentChildren, VNode } from 'preact';
import { loadLocale, translateMessage } from '../src/i18n';
import { mockSnapshots } from '../src/api/mock-snapshots';
import { MarketPriceLadder } from '../src/pages/MarketPriceLadder';
import { MarketListPanel } from '../src/pages/MarketListPanel';
import { MarketMineListings } from '../src/pages/MarketMineListings';
import { PrivacyPaymentSelector } from '../src/components/PrivacyPaymentSelector';
import { getBurnAmountAtomic } from '../src/market/transaction-summaries';
import { getValidatorMarketBuyQuote } from '../src/market/market-policy';
import { marketNetworkLabel } from '../src/market/network-label';
import { MarketGlossary } from '../src/pages/MarketGlossary';
import zh from '../src/i18n/zh-CN.json';
import { MarketBuyPayoutBreakdown } from '../src/pages/MarketBuyPayoutBreakdown';
import { estimateNetworkFee } from '../src/fees/network-fee';

function textContent(children: ComponentChildren): string {
  if (Array.isArray(children)) return children.map(textContent).join(' ');
  if (children === null || children === undefined || typeof children === 'boolean') return '';
  if (typeof children !== 'object') return String(children);
  return textContent((children as VNode).props.children);
}

const t = (key: string, values?: Record<string, string | number>) => translateMessage('zh-CN', key, values);

describe('market signet trading copy', () => {
  it('shows SIGNET in the market breadcrumb label', () => {
    expect(marketNetworkLabel('signet')).toBe('SIGNET');
    expect(marketNetworkLabel('regtest')).toBe('REGTEST');
  });

  it('shows a block below an available current price and plain opening status', async () => {
    await loadLocale('zh-CN');
    const view = MarketPriceLadder({
      locale: 'zh-CN', t, snapshot: mockSnapshots.market, marketData: null,
      hasReplay: false, lotsRead: true, isRegtest: false, marketOpen: true,
      currentPrice: 14, selectedPrice: 14, gateNodes: 1, tickRows: [],
      lotsByPrice: {}, listedLotsByPrice: {}, tradingLotsByPrice: {}, direction: 'up',
      timeoutBlocks: 100, onSelectList: () => {},
      onSelectBuy: () => {}, onChangeDirection: () => {},
    });
    const copy = textContent(view);
    expect(copy).toContain('14 sats/ZSAT');
    expect(copy).toContain(`区块 ${mockSnapshots.market.height.toLocaleString()}`);
    expect(copy).toContain('市场已开放');
    expect(copy).toContain('当前没有触发降价评估的包。');
    expect(copy).not.toContain('暂不可用');
  });

  // Fable seventh review L-1: more lots than the page reads makes higher prices look thinner than they are.
  it('says when the nodes hold more lots than the page reads', async () => {
    await loadLocale('zh-CN');
    const ladder = (lotsCapped: boolean) => textContent(MarketPriceLadder({
      locale: 'zh-CN', t, snapshot: mockSnapshots.market, marketData: null,
      hasReplay: false, lotsRead: true, lotsCapped, isRegtest: false, marketOpen: true,
      currentPrice: 14, selectedPrice: 14, gateNodes: 1, tickRows: [],
      lotsByPrice: {}, listedLotsByPrice: {}, tradingLotsByPrice: {}, direction: 'up',
      timeoutBlocks: 100, onSelectList: () => {},
      onSelectBuy: () => {}, onChangeDirection: () => {},
    }));
    expect(ladder(true)).toContain(`挂单超过 ${(5_000).toLocaleString('zh-CN')} 包`);
    expect(ladder(false)).not.toContain('挂单超过');
  });

  // CTO 2026-11-26: on a market with nothing for sale the selected row showed "0 ZSAT" and every other "— ZSAT".
  it('shows every price without lots alike: 0 once the lots are read, — before', async () => {
    const { availableZsatText } = await import('../src/pages/MarketPriceLadder');
    expect(availableZsatText(undefined, true)).toBe('0');
    expect(availableZsatText(undefined, false)).toBe('—');
    expect(availableZsatText('100000000000', true)).toBe((1_000).toLocaleString());
  });

  it('shows unavailable only when the current price is missing', async () => {
    await loadLocale('zh-CN');
    const view = MarketPriceLadder({
      locale: 'zh-CN', t, snapshot: mockSnapshots.market, marketData: null,
      hasReplay: false, lotsRead: false, isRegtest: false, marketOpen: false,
      currentPrice: null, selectedPrice: 14, gateNodes: 0, tickRows: [],
      lotsByPrice: {}, listedLotsByPrice: {}, tradingLotsByPrice: {}, direction: 'up',
      timeoutBlocks: 100, onSelectList: () => {}, onSelectBuy: () => {}, onChangeDirection: () => {},
    });
    expect(textContent(view)).toContain('暂不可用');
    expect(textContent(view)).toContain('质押节点 0/1');
  });

  it('uses the validator burn amount in the listing preview', async () => {
    await loadLocale('zh-CN');
    const burnAmountAtomic = getBurnAmountAtomic([1_000_000_000_000n], 12, 14);
    expect(burnAmountAtomic).toBe(142_800_000_000n);
    const view = MarketListPanel({
      className: '', t, priceSatsPerZsat: 12, amount: '10000', minimumLotZsat: 10_000n,
      listingMinimum: { minimumLotSats: 100_000n },
      listingSplit: { lotsZsat: [10_000n], listedZsat: 10_000n, remainderZsat: 0n }, anchorSats: 330n,
      marketOpen: true, validAmount: true, marketSubmitAvailable: true, actionNoteKey: null,
      balanceLoaded: true, availableZsat: 10_000n, balanceShortfall: 0n, burnAmountAtomic,
      currentPrice: 14, lotGrossPricesSats: [120_000n], privacy: 'semi',
      privacyPreference: 'auto', voucherCount: 20n, fullPrivacyVoucherCount: 1n,
      onAmountChange: () => {}, onPrivacyChange: () => {},
      onBuyVouchers: () => {}, onSubmit: () => {}, maxListLots: 20,
      snapshot: mockSnapshots.market, locale: 'zh-CN', simulationEnabled: false,
    });
    expect(textContent(view)).toContain('按 12 sats/ZSAT 挂 10,000 ZSAT，会销毁 1,428 ZSAT（低于现价 14.28%）');
  });

  it('uses the validator quote for actual buyer payout amounts', () => {
    const quote = getValidatorMarketBuyQuote({ lotGrossSats: [12_500n], hasReferrer: false });
    expect(quote.sellerSats).toBe(11_500n);
    expect(quote.nodeSats + quote.fixedNodeFeeSats).toBe(2_875n);
    expect(quote.noReferrerSats).toBe(625n);
    expect(quote.anchorRefunds).toEqual([330n]);
    expect(quote.outputs.reduce((sum, output) => sum + output.sats, 0n)).toBe(15_330n);
  });

  it('renders the validator payout values and what the buyer pays before the network fee', async () => {
    await loadLocale('zh-CN');
    const quote = getValidatorMarketBuyQuote({ lotGrossSats: [12_500n], hasReferrer: false });
    const view = MarketBuyPayoutBreakdown({
      quote, lotGrossSats: 12_500n, p2aMarkerSats: 240n, lotCount: 1, sellerCount: 1,
      snapshot: mockSnapshots.market,
      locale: 'zh-CN', t, noReferrerPayoutAddress: 'tb1ptest',
    });
    const copy = textContent(view).replace(/\s+/g, ' ');
    expect(copy).toContain('卖家所得 11,500 sats');
    expect(copy).toContain('节点费（含买方固定费） 2,875 sats');
    expect(copy).toContain('无引荐人地址 625 sats');
    // The anchor refund comes from the seller's own anchor input, so it is neither shown nor counted for the buyer.
    expect(copy).not.toContain('可退锚点');
    // The P2A marker output is funded by the buyer: 12,500 lots + 2,500 fixed fee + 240 marker.
    expect(copy).toContain('协议标记输出（P2A） 240 sats');
    expect(copy).toContain('包价、固定费与标记输出（另付网络费） 15,240 sats');
  });

  it('uses plain empty-price copy and one glossary list with links', async () => {
    await loadLocale('zh-CN');
    expect(t('market.emptyLots')).toBe('这个价位暂时没有在售的包。');
    expect(t('market.closestAvailable', { price: 15 })).toBe('最近可买：15 sats/ZSAT');
    expect(t('market.switchToClosest')).toBe('切换到最近可买价位');
    expect(t('market.ladder.belowCurrent')).toBe('低于现价');
    const glossary = MarketGlossary({ locale: 'zh-CN', t });
    expect((glossary.props.children as VNode[]).filter((child) => typeof child === 'object')).toHaveLength(5);
    expect(JSON.stringify(zh)).not.toContain('推荐');
  });

  it('shows only wallet network fee payment when full privacy is closed', async () => {
    await loadLocale('zh-CN');
    const view = PrivacyPaymentSelector({
      mode: 'semi', voucherCount: 20n, fullPrivacyVoucherCount: 1n,
      fullPrivacyEnabled: false, simulationEnabled: false, choiceRequired: true,
      t, onChange: () => {}, onBuyVouchers: () => {},
    });
    expect(textContent(view)).toBe('网络费由你的 BTC 钱包支付');
  });

  it('hides anchor refund and fee until a cancellation lot is selected', async () => {
    await loadLocale('zh-CN');
    const view = MarketMineListings({
      t, snapshot: mockSnapshots.market, locale: 'zh-CN',
      listings: [{ id: 'ab'.repeat(32), amountAtomic: 1_000_000_000n,
        priceSatsPerZsat: 12n, lotCount: 1, status: 'open',
        lots: [{ lotIndex: 0, valueAtomic: '1000000000', status: 'open' }] }],
      marketLots: [], lotDeliveryById: {}, selectedCancelLots: [],
      onToggle: () => {}, onCancel: () => {}, cancelAvailable: true, transactionsSupported: true, onRetry: () => {},
    });
    const copy = textContent(view);
    expect(copy).toContain('勾选要撤销的包');
    expect(copy).not.toContain('可退锚点');
    expect(copy).not.toContain('网络费');
  });
});
