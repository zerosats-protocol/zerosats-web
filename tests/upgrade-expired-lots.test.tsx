import { describe, expect, it, vi } from 'vitest';
import type { ComponentChildren, VNode } from 'preact';
import { projectNodeMyListings } from '../src/api/node-my-listings';
import type { ApiMarketLot } from '../src/api/types';
import { getMessage, loadLocale } from '../src/i18n';
import { getBuyableLotsAtPrice, getOpenLotAtomicByPrice, isCancellableLot } from '../src/market/market-lots';
import type { NodeSnapshot } from '../src/node/snapshot-types';
import { MarketMineListings } from '../src/pages/MarketMineListings';
import type { MarketLot } from '../src/pages/MarketBuyPanel';
import { marketActionReadiness } from '../src/market/market-action-readiness';
import { mockSnapshots } from '../src/api/mock-snapshots';
import type { SelectedMarketLot } from '../src/wallet/node-market-validation';

function nodes(children: ComponentChildren): VNode[] {
  if (Array.isArray(children)) return children.flatMap(nodes);
  if (!children || typeof children !== 'object') return [];
  const node = children as VNode;
  return [node, ...nodes(node.props.children)];
}

// A listing of two lots at 120 sats/ZSAT confirmed before a rule upgrade activated: at H the validator (4f68efee0)
// marks the lot still open as upgrade_expired. Lot 0 had sold before.
const id = 'ab'.repeat(32);
const lots = [
  { lotIndex: 0, valueAtomic: '500000000', unitPriceSats: '120', status: 'filled' },
  { lotIndex: 1, valueAtomic: '500000000', unitPriceSats: '120', status: 'upgrade_expired' },
];
const marketLots = lots.map((lot) => ({ listingId: id, lotIndex: lot.lotIndex, valueAtomic: lot.valueAtomic,
  priceSats: '600', unitPriceSats: 120, status: lot.status, height: 1, txIndex: 0 })) as unknown as MarketLot[];

describe('lots expired by a rule upgrade', () => {
  it('leave the ladder: no buyable lot and no amount at their price', () => {
    expect(getBuyableLotsAtPrice(marketLots, 120)).toEqual([]);
    expect(getOpenLotAtomicByPrice(marketLots, false)).toEqual({});
  });

  it('keep the seller\'s listing open, with the expired lot as the one thing to cancel', () => {
    const [listing] = projectNodeMyListings([{ listingTxid: id }], [{ id, lots }]);
    expect(listing.status).toBe('open');
    expect(listing.lots?.map((lot) => [lot.lotIndex, lot.status])).toEqual([[0, 'filled'], [1, 'upgrade_expired']]);
    expect(isCancellableLot([listing], { listingTxid: id, lotIndex: 1 }, [])).toBe(true);
    expect(isCancellableLot([listing], { listingTxid: id, lotIndex: 0 }, [])).toBe(false);
  });

  it('show the seller only "cancel to get it back": a cancel checkbox and no presignature delivery', async () => {
    const [listing] = projectNodeMyListings([{ listingTxid: id }], [{ id, lots }]);
    const view = MarketMineListings({
      t: (key) => key, snapshot: {} as NodeSnapshot, locale: 'en', listings: [listing],
      marketLots: marketLots as unknown as ApiMarketLot[], lotDeliveryById: {},
      presignNodesById: { [`${id}:1`]: { presigned: 0, nodes: 1, answered: 1, silent: [] } },
      selectedCancelLots: [], onToggle: vi.fn(), onCancel: vi.fn(), cancelAvailable: true, transactionsSupported: true,
      onRetry: vi.fn(),
    });
    const checkboxes = nodes(view).filter((node) => node.type === 'input'
      && (node.props as { type?: string }).type === 'checkbox');
    expect(checkboxes.map((checkbox) => (checkbox.props as { disabled?: boolean }).disabled)).toEqual([true, false]);
    const texts = nodes(view).map((node) => node.props.children);
    expect(texts).toContain('market.lotStatus.upgradeExpired');
    expect(texts.some((text) => typeof text === 'string' && text.startsWith('market.presign'))).toBe(false);
    await loadLocale('zh-CN');
    expect(getMessage('zh-CN', 'market.lotStatus.upgradeExpired')).toBe('规则升级后已失效 · 只能撤单取回');
    expect(getMessage('en', 'market.lotStatus.upgradeExpired'))
      .toBe('Expired by the rule upgrade · cancel to get it back');
  });

  it('can be picked and cancelled in My trades → Selling while the market price is still loading', async () => {
    await loadLocale('zh-CN');
    const t = (key: string, values?: Record<string, string | number>) => Object.entries(values ?? {})
      .reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)), getMessage('zh-CN', key));
    const [listing] = projectNodeMyListings([{ listingTxid: id }], [{ id, lots }]);
    const { cancelAvailable } = marketActionReadiness({ transactionsSupported: true, marketOpen: true,
      currentPrice: null, priceErrorCode: null, ownListingsLoading: false });
    const onToggle = vi.fn();
    const onCancel = vi.fn();
    const render = (selectedCancelLots: SelectedMarketLot[]) => nodes(MarketMineListings({
      t, snapshot: mockSnapshots.market, locale: 'zh-CN', listings: [listing],
      marketLots: marketLots as unknown as ApiMarketLot[], lotDeliveryById: {}, selectedCancelLots, onToggle,
      onCancel, cancelAvailable, transactionsSupported: true, onRetry: vi.fn(),
    }));
    type Control = { class?: string; disabled?: boolean; children?: unknown; onChange?: () => void;
      onClick?: () => void };
    const controls = (selected: SelectedMarketLot[], type: string) => render(selected)
      .filter((node) => node.type === type).map((node) => node.props as unknown as Control);
    const picked = { listingTxid: id, lotIndex: 1 };
    expect(render([]).map((node) => node.props.children)).toContain('规则升级后已失效 · 只能撤单取回');
    controls([], 'input')[1].onChange?.();
    expect(onToggle).toHaveBeenCalledWith(picked);
    const cancelButton = controls([picked], 'button').find((button) => button.class?.includes('button-primary'));
    expect(cancelButton?.children).toBe('撤销 1 包');
    expect(cancelButton?.disabled).toBe(false);
    cancelButton?.onClick?.();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

