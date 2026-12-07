import { describe, expect, it, vi } from 'vitest';
import type { ComponentChildren, VNode } from 'preact';
import { cancelAnchorInputs } from 'zerosats-validator/wallet-browser';
import { projectNodeMyListings } from '../src/api/node-my-listings';
import type { ApiMarketLot } from '../src/api/types';
import { getMessage, loadLocale } from '../src/i18n';
import { mockSnapshots } from '../src/api/mock-snapshots';
import { MarketMineListings } from '../src/pages/MarketMineListings';

// Live signet after v2 activated at block 332,462: the three lots listed before H became upgrade_expired, and every
// seller saw "No listings found". Validator dcdbd1b1b left those listings out of /status-view, which is where the
// page reads a seller's listings, and its CANCEL builder took open lots only. Validator 2c1cf1774 keeps them, each
// lot with its status (status-view-raw publicListing), and CANCEL accepts them.
// This fixture is /status-view's market.listings entry for the 16 sats/ZSAT lot in that shape.
const listingTxid = 'eee56ff4a1c231d6daf54edd3531936fa7ce678143f38f6abc0b5ffbe4b10cb5';
const expiredListing = {
  id: listingTxid,
  assignedStakeTxid: '7fa50975fe163c69f4624015a95a682699736764adfd12264e2a2ea81695b09c',
  nodePayoutScriptHex: '51201cc9fdecbee49e058e3fbdae619b9b8327606025c37f41ef759b92c77675f5fe',
  rulesVersion: 1,
  lots: [{ lotIndex: 0, valueAtomic: '1000000000000', unitPriceSats: '16', status: 'upgrade_expired',
    anchorOutpoint: { txid: listingTxid, vout: 1 },
    anchorScriptHex: '5120' + '1c'.repeat(32) }],
};
const statusView = { market: { open: true, listings: [expiredListing] } };
// An x-only key that is not the seller's anchor key (the secp256k1 generator's x coordinate).
const OTHER_ANCHOR_KEY = '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';

function nodes(children: ComponentChildren): VNode[] {
  if (Array.isArray(children)) return children.flatMap(nodes);
  if (!children || typeof children !== 'object') return [];
  const node = children as VNode;
  return [node, ...nodes(node.props.children)];
}

function cancelError(view: unknown): string | undefined {
  try {
    cancelAnchorInputs(view, listingTxid, OTHER_ANCHOR_KEY, [0]);
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return undefined;
}

describe('a lot a rule upgrade expired, as /status-view lists it from validator 2c1cf1774', () => {
  it('is in the seller\'s listings, with "cancel to get it back" and a checkbox to pick it', async () => {
    await loadLocale('zh-CN');
    const listings = projectNodeMyListings([{ listingTxid }], statusView.market.listings);
    expect(listings.map((listing) => [listing.id, listing.status])).toEqual([[listingTxid, 'open']]);
    const view = nodes(MarketMineListings({
      t: (key, values) => Object.entries(values ?? {}).reduce((message, [name, value]) =>
        message.replaceAll(`{${name}}`, String(value)), getMessage('zh-CN', key)),
      snapshot: mockSnapshots.market, locale: 'zh-CN', listings, marketLots: [] as ApiMarketLot[],
      lotDeliveryById: {}, selectedCancelLots: [], onToggle: vi.fn(), onCancel: vi.fn(), cancelAvailable: true,
      transactionsSupported: true,
      onRetry: vi.fn(),
    }));
    expect(view.map((node) => node.props.children)).toContain('规则升级后已失效 · 只能撤单取回');
    const checkbox = view.find((node) => node.type === 'input');
    expect((checkbox?.props as { disabled?: boolean } | undefined)?.disabled).toBe(false);
  });

  it('is accepted by the validator\'s CANCEL builder; only a sold or refunded lot is refused as not open', () => {
    // The status check passes; the next check, that the anchor is the seller's, refuses another key.
    expect(cancelError(statusView)).toBe('CANCEL_ANCHOR_NOT_OWNED');
    for (const status of ['sold', 'refunded']) {
      const closed = { market: { open: true, listings: [{ ...expiredListing,
        lots: [{ ...expiredListing.lots[0], status }] }] } };
      expect(cancelError(closed)).toBe('CANCEL_LOT_NOT_OPEN');
    }
  });
});
