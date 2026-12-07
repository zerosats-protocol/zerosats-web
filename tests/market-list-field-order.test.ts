import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import { MarketListPanel } from '../src/pages/MarketListPanel';
import { mockSnapshots } from '../src/api/mock-snapshots';

type Props = Parameters<typeof MarketListPanel>[0];

function panel(overrides: Partial<Props>): VNode {
  const props = {
    className: '', t: (key: string) => key, priceSatsPerZsat: 15, amount: '', minimumLotZsat: 10_000n,
    listingMinimum: { minimumLotSats: 100_000n },
    listingSplit: { lotsZsat: [], listedZsat: 0n, remainderZsat: 0n }, anchorSats: 330n, marketOpen: true, validAmount: false, marketSubmitAvailable: true,
    balanceLoaded: true, availableZsat: null, balanceShortfall: 0n, burnAmountAtomic: null, lotGrossPricesSats: [], privacy: 'semi',
    privacyPreference: 'auto', voucherCount: 0n, fullPrivacyVoucherCount: null,
    onAmountChange: () => {}, onPrivacyChange: () => {}, onBuyVouchers: () => {}, onSubmit: () => {},
    maxListLots: 20, snapshot: mockSnapshots.market, locale: 'en', simulationEnabled: true,
    ...overrides,
  } as Props;
  return MarketListPanel(props) as VNode;
}

// Depth-first list of [element type, props] in render order.
function flatten(node: unknown, out: Array<{ type: unknown; props: Record<string, unknown> }> = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { for (const child of node) flatten(child, out); return out; }
  const vnode = node as { type?: unknown; props?: Record<string, unknown> };
  if (vnode.props) out.push({ type: vnode.type, props: vnode.props });
  flatten(vnode.props?.children, out);
  return out;
}

describe('listing form field order', () => {
  it('asks only for the ZSAT amount: lots are split automatically, with no lot count to enter', () => {
    const nodes = flatten(panel({}));
    expect(nodes.findIndex((node) => node.type === 'label' && node.props.for === 'market-amount')).toBeGreaterThan(-1);
    expect(nodes.some((node) => node.props.id === 'market-parts')).toBe(false);
  });

  it('shows the minimum right after the amount, then the standard sizes, until the amount makes a lot', () => {
    const nodes = flatten(panel({}));
    const amountInput = nodes.findIndex((node) => node.props.id === 'market-amount');
    const minimum = nodes.findIndex((node) => node.props.id === 'market-amount-minimum');
    const sizes = nodes.findIndex((node) => node.props.id === 'market-lot-sizes');
    expect(minimum).toBeGreaterThan(amountInput);
    expect(sizes).toBeGreaterThan(minimum);
    expect(nodes.some((node) => node.props.id === 'market-lot-split')).toBe(false);
    // Before the amount makes a lot, the fee is estimated for one lot (the estimator refuses zero lots).
    const fee = nodes.find((node) => (node.props as { type?: string }).type === 'LIST');
    expect(fee?.props.params).toEqual({ lotCount: 1 });
  });

  it('turns listing off with the reason when the nodes report no rule version', () => {
    const nodes = flatten(panel({ amount: '37500', minimumLotZsat: null,
      listingMinimum: { reasonCode: 'RULE_VERSION_UNAVAILABLE' },
      listingSplit: { lotsZsat: [], listedZsat: 0n, remainderZsat: 37_500n } }));
    expect(nodes.find((node) => node.props.id === 'market-rule-version-unavailable')?.props.children)
      .toBe('market.standardLots.ruleVersionUnavailable');
    expect(nodes.some((node) => node.props.id === 'market-lot-sizes')).toBe(false);
    expect(nodes.some((node) => node.props.id === 'market-amount-minimum')).toBe(false);
    expect(nodes.find((node) => node.type === 'button' && node.props.class === 'button button-primary button-wide')
      ?.props.disabled).toBe(true);
  });

  it('asks for a page update when the nodes run a rule version this page does not know', () => {
    const t = (key: string, values?: Record<string, string | number>) => `${key}:${values?.version ?? ''}`;
    const nodes = flatten(panel({ t, minimumLotZsat: null,
      listingMinimum: { reasonCode: 'RULE_VERSION_UNSUPPORTED', ruleVersion: 2 } }));
    expect(nodes.find((node) => node.props.id === 'market-rule-version-unavailable')?.props.children)
      .toBe('market.standardLots.ruleVersionUnsupported:2');
  });

  it('shows the split and what stays in the wallet once the amount makes lots', () => {
    const nodes = flatten(panel({ amount: '37500', validAmount: true,
      listingSplit: { lotsZsat: [10_000n, 20_000n], listedZsat: 30_000n, remainderZsat: 7_500n } }));
    expect(nodes.some((node) => node.props.id === 'market-amount-minimum')).toBe(false);
    const split = nodes.find((node) => node.props.id === 'market-lot-split');
    expect(flatten(split?.props.children).map((node) => node.props.children)).toEqual([
      'market.standardLots.split', ['1 × 10,000market.lotGroups.joiner1 × 20,000', ' ZSAT'],
    ]);
    const remainder = nodes.find((node) => node.props.id === 'market-lot-remainder');
    expect(remainder?.props.children).toBe('market.standardLots.remainder');
  });
});
