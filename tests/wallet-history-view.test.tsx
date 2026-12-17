import { describe, expect, it, vi } from 'vitest';
import { Fragment, type ComponentChildren, type VNode } from 'preact';
import { translateMessage } from '../src/i18n';
import { CopyableSensitiveIdentifier } from '../src/components/CopyableSensitiveIdentifier';
import { WalletRecentHistoryRows } from '../src/components/WalletRecentHistory';
import { MarketTradeHistory } from '../src/pages/MarketTradeHistory';
import type { WalletHistoryEntry } from '../src/wallet/wallet-history';

const t = (key: string, values?: Record<string, string | number>) => translateMessage('en', key, values);

// Renders plain elements and the identifier component (it has no hooks); other components stay unrendered.
function expand(children: ComponentChildren): VNode[] {
  if (Array.isArray(children)) return children.flatMap(expand);
  if (!children || typeof children !== 'object') return [];
  const node = children as VNode;
  if (node.type === CopyableSensitiveIdentifier) {
    return [node, ...expand(CopyableSensitiveIdentifier(node.props as never))];
  }
  if (typeof node.type === 'function' && node.type !== Fragment) return [node];
  return [node, ...expand((node.props as { children?: ComponentChildren }).children)];
}

function textOf(children: ComponentChildren): string {
  if (Array.isArray(children)) return children.map(textOf).join('');
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  if (!children || typeof children !== 'object') return '';
  const node = children as VNode;
  if (node.type === CopyableSensitiveIdentifier) return textOf(CopyableSensitiveIdentifier(node.props as never));
  if (typeof node.type === 'function' && node.type !== Fragment) return '';
  return textOf((node.props as { children?: ComponentChildren }).children);
}

const BUY_TXID = '1a'.repeat(32);
const SELL_TXID = '2b'.repeat(32);
const CANCEL_TXID = '3c'.repeat(32);
const entries: WalletHistoryEntry[] = [
  { kind: 'buy', txid: BUY_TXID, height: 812, lotCount: 2, amountAtomic: 150_000_000n, status: 'confirmed' },
  { kind: 'sell', txid: SELL_TXID, height: 810, lotCount: 1, amountAtomic: 100_000_000n, unitPriceSats: 1200n,
    sats: 1200n, status: 'confirmed' },
  { kind: 'cancel', txid: CANCEL_TXID, height: null, lotCount: 3, amountAtomic: 250_000_000n, status: 'pending' },
];

describe('market History tab', () => {
  it('renders one row per entry with block, type, lots, ZSAT, price, sats, status and shortened txid', () => {
    const view = MarketTradeHistory({ t, locale: 'en', entries, loading: false, failed: false, unavailable: false });
    const rows = expand(view).filter((node) => node.type === 'tr');
    const cells = rows.map((row) => expand((row.props as { children?: ComponentChildren }).children)
      .filter((node) => node.type === 'td' || node.type === 'th')
      .map((cell) => textOf((cell.props as { children?: ComponentChildren }).children)));
    expect(cells).toEqual([
      ['Block', 'Type', 'Lots', 'ZSAT', 'Price (sats per ZSAT)', 'Total sats', 'Status', 'Transaction ID'],
      ['812', 'Buy', '2', '1.5', '—', '—', 'Confirmed', '1a1a1a1a…1a1a1a1a'],
      ['810', 'Sell', '1', '1', '1,200', '1,200', 'Confirmed', '2b2b2b2b…2b2b2b2b'],
      ['—', 'Cancel', '3', '2.5', '—', '—', 'Waiting for a block', '3c3c3c3c…3c3c3c3c'],
    ]);
  });

  it('shows the empty message when the wallet has no history', () => {
    const view = MarketTradeHistory({ t, locale: 'en', entries: [], loading: false, failed: false,
      unavailable: false });
    expect(textOf(view)).toBe('HistoryYour trades and transfersNo trades or transfers yet.');
  });
});

describe('wallet panel recent history', () => {
  it('shows only the newest entry and a View all button', () => {
    const onViewAll = vi.fn();
    const many: WalletHistoryEntry[] = [
      ...entries,
      { kind: 'claim', txid: '4d'.repeat(32), height: 700, amountAtomic: 500_000_000n, status: 'confirmed' },
    ];
    const view = WalletRecentHistoryRows({ t, locale: 'en', entries: many, loading: false, failed: false, onViewAll });
    const rows = expand(view).filter((node) => node.type === 'div');
    expect(rows.map((row) => textOf(row))).toEqual([
      'Recent transactions',
      'Buy · 1.5 ZSATBlock 812',
    ]);
    const closed = WalletRecentHistoryRows({ t, locale: 'en', entries: many, loading: false, failed: false });
    expect(expand(closed).filter((node) => node.type === 'button')).toHaveLength(0);
    const button = expand(view).find((node) => node.type === 'button');
    expect(textOf(button)).toBe('View all →');
    (button?.props as unknown as { onClick: () => void }).onClick();
    expect(onViewAll).toHaveBeenCalledTimes(1);
  });
});
