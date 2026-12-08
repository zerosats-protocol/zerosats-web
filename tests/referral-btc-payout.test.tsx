import { describe, expect, it, vi } from 'vitest';
import type { VNode } from 'preact';

vi.mock('../src/node/network', async (original) => ({ ...await original<object>(), ACTIVE_NETWORK: 'signet' }));
const { ReferralBtcPayout } = await import('../src/components/ReferralBtcPayout');
import { explorerAddressUrl } from '../src/format/explorer-tx-url';

const address = `tb1p${'q'.repeat(58)}`;

function text(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(text).join('');
  if (typeof node === 'object') {
    const vnode = node as VNode<{ children?: unknown; href?: string }>;
    return `${vnode.props.href ? `[${vnode.props.href}]` : ''}${text(vnode.props.children)}`;
  }
  return String(node);
}

// CTO 2026-12-07 (option B): under "btc-10pct" the referral page shows where referrals are paid and the explorer page
// to check them on chain, never totals from the nodes' unchecked per-MINT fields (L-4).
describe('the BTC referral payout a referrer sees', () => {
  it('links a Taproot address to its explorer page, and nothing else', () => {
    expect(explorerAddressUrl(address, 'signet')).toBe(`https://mempool.space/signet/address/${address}`);
    const mainnet = `bc1p${'q'.repeat(58)}`;
    expect(explorerAddressUrl(mainnet, 'mainnet')).toBe(`https://mempool.space/address/${mainnet}`);
    expect(explorerAddressUrl(address, 'regtest')).toBeNull();
    for (const bad of [`${address}/x`, address.toUpperCase(), `tb1q${'q'.repeat(58)}`, `tb1p${'b'.repeat(58)}`]) {
      expect(explorerAddressUrl(bad, 'signet'), bad).toBeNull();
    }
  });

  it('shows the address with its explorer link and the advice, or only the advice before a registration', () => {
    const t = (key: string) => key;
    const shown = text(ReferralBtcPayout({ payoutAddress: address, t }));
    expect(shown).toContain('referral.btcPayoutAddress');
    expect(shown).toContain(`[https://mempool.space/signet/address/${address}]referral.btcExplorerLink`);
    expect(shown).toContain('referral.btcPaidInMint');
    expect(text(ReferralBtcPayout({ payoutAddress: null, t }))).toBe('referral.btcPaidInMint');
  });
});
