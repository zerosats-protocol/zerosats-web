import { describe, expect, it, vi } from 'vitest';
import type { ComponentChildren, VNode } from 'preact';
import { MarketMineListings } from '../src/pages/MarketMineListings';
import type { NodeSnapshot } from '../src/node/snapshot-types';

function nodes(children: ComponentChildren): VNode[] {
  if (Array.isArray(children)) return children.flatMap(nodes);
  if (!children || typeof children !== 'object') return [];
  const node = children as VNode;
  return [node, ...nodes(node.props.children)];
}

describe('my listings presign status', () => {
  it('allows only the open lot after lot 0 sold and refunds one anchor', () => {
    const id = 'ab'.repeat(32);
    const toggle = vi.fn();
    const view = MarketMineListings({
      t: (key, values) => values?.count === undefined ? key : `${key}:${values.count}`,
      snapshot: {} as NodeSnapshot,
      locale: 'en',
      listings: [{
        id, amountAtomic: 1_000_000_000n, priceSatsPerZsat: 120n, lotCount: 2, status: 'open',
        lots: [
          { lotIndex: 0, valueAtomic: '500000000', status: 'filled' },
          { lotIndex: 1, valueAtomic: '500000000', status: 'open' },
        ],
      }],
      marketLots: [], lotDeliveryById: {}, selectedCancelLots: [{ listingTxid: id, lotIndex: 1 }],
      onToggle: toggle, onCancel: vi.fn(), cancelAvailable: true, transactionsSupported: true, onRetry: vi.fn(),
    });
    const checkboxes = nodes(view).filter((node) => node.type === 'input'
      && (node.props as { type?: string }).type === 'checkbox');
    expect(checkboxes.map((checkbox) => {
      const props = checkbox.props as { disabled?: boolean; checked?: boolean };
      return [props.disabled ?? false, props.checked ?? false];
    }))
      .toEqual([[true, false], [false, true]]);
    const refund = nodes(view).find((node) => node.type === 'strong');
    expect(refund?.props.children).toEqual(['330', ' sats']);
    ((checkboxes[1].props as unknown as { onChange: () => void }).onChange)();
    expect(toggle).toHaveBeenCalledWith({ listingTxid: id, lotIndex: 1 });
  });

  it('disables an open lot when its anchor is spent in the mempool', () => {
    const id = 'cd'.repeat(32);
    const view = MarketMineListings({
      t: (key) => key,
      snapshot: {} as NodeSnapshot,
      locale: 'en',
      listings: [{ id, amountAtomic: 500_000_000n, priceSatsPerZsat: 120n, lotCount: 1,
        status: 'open', lots: [{ lotIndex: 0, valueAtomic: '500000000', status: 'open' }] }],
      marketLots: [{ listingId: id, lotIndex: 0, valueAtomic: '500000000', priceSats: '60000',
        unitPriceSats: 120, status: 'open', height: 1, txIndex: 0, anchorSpentInMempool: true }],
      lotDeliveryById: {}, selectedCancelLots: [], onToggle: vi.fn(), onCancel: vi.fn(),
      cancelAvailable: true, transactionsSupported: true, onRetry: vi.fn(),
    });
    const checkbox = nodes(view).find((node) => node.type === 'input'
      && (node.props as { type?: string }).type === 'checkbox');
    expect((checkbox?.props as { disabled?: boolean }).disabled).toBe(true);
    expect(nodes(view).some((node) => node.props.children === 'market.tradingPending')).toBe(true);
  });

  it('shows the loading message while the wallet is connecting', () => {
    const view = MarketMineListings({
      t: (key) => key,
      snapshot: {} as NodeSnapshot,
      locale: 'zh-CN',
      listings: [],
      loading: false,
      connecting: true,
      lotDeliveryById: {},
      selectedCancelLots: [],
      marketLots: [],
      onToggle: vi.fn(),
      onCancel: vi.fn(),
      cancelAvailable: true, transactionsSupported: true,
      onRetry: vi.fn(),
    });
    const keys = nodes(view).map((node) => node.props.children);
    expect(keys).toContain('market.loadingOwnListings');
    expect(keys).not.toContain('market.noOwnListings');
  });

  it('shows loading instead of an empty-wallet result before the scan completes', () => {
    const view = MarketMineListings({
      t: (key) => key,
      snapshot: {} as NodeSnapshot,
      locale: 'en',
      listings: [],
      loading: true,
      lotDeliveryById: {},
      selectedCancelLots: [],
      marketLots: [],
      onToggle: vi.fn(),
      onCancel: vi.fn(),
      cancelAvailable: true, transactionsSupported: true,
      onRetry: vi.fn(),
    });
    const keys = nodes(view).map((node) => node.props.children);
    expect(keys).toContain('market.loadingOwnListings');
    expect(keys).not.toContain('market.noOwnListings');
  });

  it.each([
    [2, false, 'market.presignDelivered'],
    [0, true, 'market.presignWaiting'],
    [0, false, 'market.presignMissingBrowser'],
  ])('uses %s of 2 nodes presigned and local queue=%s to show %s', (presigned, queued, expectedKey) => {
    const id = 'cd'.repeat(32);
    const view = MarketMineListings({
      t: (key) => key,
      snapshot: {} as NodeSnapshot,
      locale: 'en',
      listings: [{ id, amountAtomic: 1_000_000_000n, priceSatsPerZsat: 120n,
        lotCount: 1, status: 'open',
        lots: [{ lotIndex: 0, valueAtomic: '1000000000', status: 'open' }] }],
      lotDeliveryById: {},
      presignNodesById: { [`${id}:0`]: { presigned, nodes: 2, answered: 2, silent: [] } },
      queuedById: { [`${id}:0`]: queued },
      selectedCancelLots: [],
      marketLots: [],
      onToggle: vi.fn(),
      onCancel: vi.fn(),
      cancelAvailable: true, transactionsSupported: true,
      onRetry: vi.fn(),
    });
    expect(nodes(view).some((node) => node.props.children === expectedKey)).toBe(true);
  });

  it('says the presignatures are kept in this page only when browser storage did not take them', () => {
    const view = (presignsInPageOnly: boolean) => MarketMineListings({
      t: (key) => key, snapshot: {} as NodeSnapshot, locale: 'en', listings: [], lotDeliveryById: {},
      presignsInPageOnly, selectedCancelLots: [], marketLots: [], onToggle: vi.fn(), onCancel: vi.fn(),
      cancelAvailable: true, transactionsSupported: true, onRetry: vi.fn(),
    });
    const shown = (inPageOnly: boolean) => nodes(view(inPageOnly)).map((node) => node.props.children);
    expect(shown(true)).toContain('market.presignPageOnly');
    expect(shown(false)).not.toContain('market.presignPageOnly');
  });

  // Signet 2026-11-28: node 2 lacked a lot's presignature for about a day while the lot showed as listed.
  it.each([
    [true, true],
    [false, false],
  ])('shows a lot one of two nodes lacks as listed on 1/2 nodes (browser has it: %s, retry shown: %s)',
    (queued, retryShown) => {
      const retry = vi.fn();
      const id = '34'.repeat(32);
      const view = MarketMineListings({
        t: (key, values) => values?.nodes === undefined ? key : `${key}:${values.presigned}/${values.nodes}`,
        snapshot: {} as NodeSnapshot,
        locale: 'en',
        listings: [{ id, amountAtomic: 1_000_000_000n, priceSatsPerZsat: 130n,
          lotCount: 1, status: 'open',
          lots: [{ lotIndex: 0, valueAtomic: '1000000000', status: 'open' }] }],
        lotDeliveryById: {},
        presignNodesById: { [`${id}:0`]: { presigned: 1, nodes: 2, answered: 2, silent: [] } },
        queuedById: { [`${id}:0`]: queued }, uploadableById: { [`${id}:0`]: queued },
        selectedCancelLots: [],
        marketLots: [],
        onToggle: vi.fn(),
        onCancel: vi.fn(),
        cancelAvailable: true, transactionsSupported: true,
        onRetry: retry,
      });
      const all = nodes(view);
      const keys = all.map((node) => node.props.children);
      // CTO 2026-11-30: without the presignature here, the row says to open the browser that listed it.
      expect(keys).toContain(queued ? 'market.presignPartial:1/2' : 'market.presignPartialElsewhere:1/2');
      expect(keys).not.toContain('market.presignDelivered');
      const button = all.find((node) => node.type === 'button' && node.props.children === 'market.presignRetry');
      expect(button !== undefined).toBe(retryShown);
      if (button) {
        ((button.props as unknown as { onClick: () => void }).onClick)();
        expect(retry).toHaveBeenCalledTimes(1);
      }
    });

  // A node that did not answer is named, and gets no Retry.
  it('names a node that did not answer instead of offering Retry for a lot every answering node holds', () => {
    const id = '78'.repeat(32);
    const view = MarketMineListings({
      t: (key, values) => (values?.node === undefined ? key
        : `${key}:${values.presigned}/${values.nodes}:${values.node}`),
      snapshot: {} as NodeSnapshot,
      locale: 'en',
      listings: [{ id, amountAtomic: 1_000_000_000n, priceSatsPerZsat: 130n,
        lotCount: 1, status: 'open',
        lots: [{ lotIndex: 0, valueAtomic: '1000000000', status: 'open' }] }],
      lotDeliveryById: {},
      presignNodesById: { [`${id}:0`]: { presigned: 1, nodes: 2, answered: 1, silent: ['198.51.100.2:8443'] } },
      queuedById: { [`${id}:0`]: true },
      selectedCancelLots: [],
      marketLots: [],
      onToggle: vi.fn(),
      onCancel: vi.fn(),
      cancelAvailable: true, transactionsSupported: true,
      onRetry: vi.fn(),
    });
    const all = nodes(view);
    expect(all.map((node) => node.props.children)).toContain('market.presignSilent:1/2:198.51.100.2:8443');
    expect(all.some((node) => node.type === 'button' && node.props.children === 'market.presignRetry')).toBe(false);
  });

  // Fable fourth review 2026-11-29 L-1: an upload this page saw delivered hid a node that still lacked the lot.
  it('shows the node counts, not a delivered upload answer, once the counts say a node lacks the lot', () => {
    const id = '56'.repeat(32);
    const view = MarketMineListings({
      t: (key, values) => values?.nodes === undefined ? key : `${key}:${values.presigned}/${values.nodes}`,
      snapshot: {} as NodeSnapshot,
      locale: 'en',
      listings: [{ id, amountAtomic: 1_000_000_000n, priceSatsPerZsat: 130n,
        lotCount: 1, status: 'open',
        lots: [{ lotIndex: 0, valueAtomic: '1000000000', status: 'open' }] }],
      lotDeliveryById: { [`${id}:0`]: 'delivered' },
      presignNodesById: { [`${id}:0`]: { presigned: 1, nodes: 2, answered: 2, silent: [] } },
      queuedById: { [`${id}:0`]: true },
      selectedCancelLots: [],
      marketLots: [],
      onToggle: vi.fn(),
      onCancel: vi.fn(),
      cancelAvailable: true, transactionsSupported: true,
      onRetry: vi.fn(),
    });
    const keys = nodes(view).map((node) => node.props.children);
    expect(keys).toContain('market.presignPartial:1/2');
    expect(keys).not.toContain('market.presignDelivered');
  });

  // The counts are read again once an upload ends; until then a lot still reads as the counts last said.
  it('keeps to the node counts over a delivered upload answer until they are read again', () => {
    const id = 'ef'.repeat(32);
    const view = MarketMineListings({
      t: (key) => key,
      snapshot: {} as NodeSnapshot,
      locale: 'en',
      listings: [{ id, amountAtomic: 1_000_000_000n, priceSatsPerZsat: 120n,
        lotCount: 1, status: 'open',
        lots: [{ lotIndex: 0, valueAtomic: '1000000000', status: 'open' }] }],
      lotDeliveryById: { [`${id}:0`]: 'delivered' },
      presignNodesById: { [`${id}:0`]: { presigned: 0, nodes: 2, answered: 2, silent: [] } },
      queuedById: { [`${id}:0`]: true },
      selectedCancelLots: [],
      marketLots: [],
      onToggle: vi.fn(),
      onCancel: vi.fn(),
      cancelAvailable: true, transactionsSupported: true,
      onRetry: vi.fn(),
    });
    const keys = nodes(view).map((node) => node.props.children);
    expect(keys).toContain('market.presignWaiting');
    expect(keys).not.toContain('market.presignDelivered');
  });

  it('shows one pending status for an unconfirmed listing and no per-lot rows', () => {
    const id = '12'.repeat(32);
    const view = MarketMineListings({
      t: (key) => key,
      snapshot: {} as NodeSnapshot,
      locale: 'en',
      listings: [{ id, amountAtomic: 1_000_000_000_000n, priceSatsPerZsat: 20n, lotCount: 2, status: 'pending' }],
      lotDeliveryById: {},
      selectedCancelLots: [],
      marketLots: [],
      onToggle: vi.fn(),
      onCancel: vi.fn(),
      cancelAvailable: true, transactionsSupported: true,
      onRetry: vi.fn(),
    });
    const keys = nodes(view).map((node) => node.props.children);
    expect(keys.filter((key) => key === 'market.presignPending')).toHaveLength(1);
    expect(nodes(view).some((node) => (node.props as { class?: string }).class === 'presign-delivery presign-delivery-pending'))
      .toBe(false);
  });

  it('shows an upload failure beside its lot and retries when clicked', () => {
    const retry = vi.fn();
    const id = 'ab'.repeat(32);
    const view = MarketMineListings({
      t: (key) => key,
      snapshot: {} as NodeSnapshot,
      locale: 'en',
      listings: [{ id, amountAtomic: 1_000_000_000n, priceSatsPerZsat: 120n,
        lotCount: 1, status: 'open',
        lots: [{ lotIndex: 0, valueAtomic: '1000000000', status: 'open' }] }],
      lotDeliveryById: { [`${id}:0`]: 'failed' },
      selectedCancelLots: [],
      marketLots: [],
      onToggle: vi.fn(),
      onCancel: vi.fn(),
      cancelAvailable: true, transactionsSupported: true,
      onRetry: retry,
    });
    const all = nodes(view);
    expect(all.some((node) => node.props.children === 'market.presignFailed')).toBe(true);
    const button = all.find((node) => node.type === 'button'
      && node.props.children === 'market.presignRetry');
    expect(button).toBeDefined();
    ((button!.props as unknown as { onClick: () => void }).onClick)();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  // Fable review 16, M-1: which nodes judged the presignature invalid comes from the queue (invalidOn), not from the
  // latest upload, and a node that judged it so is not offered the same presignature again.
  describe('a presignature a node judged invalid', () => {
    const id = '56'.repeat(32);
    const row = (presigned: number, rejectedBy: string[], uploadable: boolean) => {
      const retry = vi.fn();
      const view = MarketMineListings({
        t: (key, values) => (values ? `${key}:${values.presigned}/${values.nodes}:${values.node}` : key),
        snapshot: {} as NodeSnapshot, locale: 'en',
        listings: [{ id, amountAtomic: 1_000_000_000n, priceSatsPerZsat: 130n, lotCount: 1, status: 'open',
          lots: [{ lotIndex: 0, valueAtomic: '1000000000', status: 'open' }] }],
        lotDeliveryById: {},
        presignNodesById: { [`${id}:0`]: { presigned, nodes: 2, answered: 2, silent: [] } },
        queuedById: { [`${id}:0`]: true }, rejectedById: { [`${id}:0`]: rejectedBy },
        uploadableById: { [`${id}:0`]: uploadable },
        selectedCancelLots: [], marketLots: [], onToggle: vi.fn(), onCancel: vi.fn(),
        cancelAvailable: true, transactionsSupported: true, onRetry: retry,
      });
      const all = nodes(view);
      return { keys: all.map((node) => node.props.children),
        retry: all.some((node) => node.type === 'button' && node.props.children === 'market.presignRetry') };
    };

    it('names the node that judged it invalid on a lot another node holds, without Retry', () => {
      const shown = row(1, ['node-a.test'], false);
      expect(shown.keys).toContain('market.presignPartialRejected:1/2:node-a.test');
      expect(shown.retry).toBe(false);
    });

    it('says to cancel and list again when every answering node judged it invalid', () => {
      const shown = row(0, ['node-a.test', 'node-b.test'], false);
      expect(shown.keys).toContain('market.presignInvalidAll');
      expect(shown.retry).toBe(false);
    });

    it('offers Retry only when an answering node lacks it and still takes it', () => {
      expect(row(1, [], true).retry).toBe(true);
      expect(row(1, [], false).retry).toBe(false);
    });
  });
});

