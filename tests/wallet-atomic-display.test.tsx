import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import { formatWalletBalance } from '../src/pages/wallet-balance-display';
import { NodeRefundNotes } from '../src/components/NodeRefundNotes';

describe('wallet atomic display', () => {
  it('shows exact available and pending fractions while keeping demo integer formatting', () => {
    expect(formatWalletBalance(0n, 1_111_11111111n, 'en')).toBe('1,111.11111111');
    expect(formatWalletBalance(0n, 60_000_00000000n, 'en')).toBe('60,000');
    expect(formatWalletBalance(60_000n, undefined, 'en')).toBe('60,000');
  });

  it('shows refund fractions from atomic balances', () => {
    const element = NodeRefundNotes({
      balance: {
        availableZsat: 0n,
        pendingZsat: 0n,
        voucherCount: 0n,
        pendingRefundZsat: 0n,
        pendingRefundAtomic: 111_11111111n,
        singleNodeRefundZsat: 60_000n,
        singleNodeRefundAtomic: 60_000_00000000n,
      },
      locale: 'en',
      t: (_key, values) => String(values?.amount),
    }) as VNode;
    const children = element.props.children as VNode[];
    expect(children[1].props.children).toBe('111.11111111');
    expect(children[2].props.children).toBe('60,000');
  });
});
