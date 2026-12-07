import { describe, expect, it, vi } from 'vitest';
import type { ComponentChildren, VNode } from 'preact';
import type { ZsatApi } from '../src/api/types';
import { WalletActivity } from '../src/components/WalletActivity';

vi.mock('preact/hooks', () => ({
  useEffect: () => undefined,
  useState: (initialValue: unknown) => [initialValue, () => undefined],
}));

function textOf(children: ComponentChildren): string {
  if (Array.isArray(children)) return children.map(textOf).join('');
  if (children === null || children === undefined || typeof children === 'boolean') return '';
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  return textOf((children as VNode).props.children);
}

function renderPending(pendingZsat: bigint, pendingAtomic?: bigint, visible = true): string {
  const activity = WalletActivity({
    api: {} as ZsatApi,
    dataVersion: 0,
    locale: 'en',
    pendingZsat,
    pendingAtomic,
    visible,
    remainingBlocks: 0,
    claimReady: true,
    t: (key, values) => `${key}:${values?.amount ?? ''}`,
    onNavigate: () => undefined,
    onTransferVouchers: () => undefined,
  });
  return textOf(activity);
}

describe('wallet pending balance', () => {
  it('shows all three pending amounts with full atomic precision', () => {
    const text = renderPending(61_111n, 6_111_111_111_111n);
    expect(text).toContain('61,111.11111111 ZSAT');
    expect(text).toContain('wallet.claimReadyStatus:61,111.11111111');
    expect(text).toContain('wallet.claimNow:61,111.11111111');
  });

  it('falls back to integer ZSAT when no atomic amount is provided', () => {
    const text = renderPending(61_111n);
    expect(text).toContain('61,111 ZSAT');
    expect(text).toContain('wallet.claimReadyStatus:61,111');
    expect(text).toContain('wallet.claimNow:61,111');
  });

  it('keeps the claim action visible for a fractional pending amount', () => {
    const text = renderPending(0n, 50_000_000n);
    expect(text).toContain('0.5 ZSAT');
    expect(text).toContain('wallet.claimNow:0.5');
  });

  it('masks pending amounts and voucher counts until balance is revealed', () => {
    const text = renderPending(61_111n, 6_111_111_111_111n, false);
    expect(text).toContain('••••••');
    expect(text).not.toContain('61,111');
    expect(text).not.toContain('privacy vouchers');
  });
});
