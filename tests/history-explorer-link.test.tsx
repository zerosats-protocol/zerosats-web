import { describe, expect, it, vi } from 'vitest';
import { Fragment, type ComponentChildren, type VNode } from 'preact';
import { translateMessage } from '../src/i18n';
import { CopyableSensitiveIdentifier } from '../src/components/CopyableSensitiveIdentifier';
import { MarketTradeHistory } from '../src/pages/MarketTradeHistory';
import type { WalletHistoryEntry } from '../src/wallet/wallet-history';

// Founder feedback 11-09: every txid the site shows opens its mempool.space page. Unit tests otherwise run on regtest,
// which has no public explorer, so this file runs the history table as a signet build.
vi.mock('../src/node/network', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/node/network')>(),
  ACTIVE_NETWORK: 'signet',
}));

const t = (key: string, values?: Record<string, string | number>) => translateMessage('en', key, values);

function identifierControls(children: ComponentChildren): VNode[] {
  if (Array.isArray(children)) return children.flatMap(identifierControls);
  if (!children || typeof children !== 'object') return [];
  const node = children as VNode;
  if (node.type === CopyableSensitiveIdentifier) return [node];
  if (typeof node.type === 'function' && node.type !== Fragment) return [];
  return identifierControls((node.props as { children?: ComponentChildren }).children);
}

const BUY_TXID = '1a'.repeat(32);
const TRANSFER_TXID = '2b'.repeat(32);
const entries: WalletHistoryEntry[] = [
  { kind: 'buy', txid: BUY_TXID, height: 812, lotCount: 2, amountAtomic: 150_000_000n, status: 'confirmed' },
  { kind: 'transfer-out', txid: TRANSFER_TXID, height: null, amountAtomic: 100_000_000n, status: 'pending' },
];

describe('market History tab txid links', () => {
  it('links each txid, confirmed or pending, to its mempool.space signet page and keeps the copy button', () => {
    const view = MarketTradeHistory({ t, locale: 'en', entries, loading: false, failed: false, unavailable: false });
    const controls = identifierControls(view);
    expect(controls.map((control) => (control.props as { href?: string }).href)).toEqual([
      `https://mempool.space/signet/tx/${BUY_TXID}`,
      `https://mempool.space/signet/tx/${TRANSFER_TXID}`,
    ]);
    const rendered = CopyableSensitiveIdentifier(controls[0].props as never);
    const link = (rendered.props as { children: VNode[] }).children[0];
    expect(link.type).toBe('a');
    expect(link.props).toMatchObject({
      href: `https://mempool.space/signet/tx/${BUY_TXID}`, target: '_blank', rel: 'noopener noreferrer',
    });
  });
});
