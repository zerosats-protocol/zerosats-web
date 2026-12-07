import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import { visiblePendingClaimDetails } from '../src/components/HomePendingClaim';
import { MintEndedSummary, mintShareCountFromCursor } from '../src/components/MintEndedResults';
import { emptyScanCursor } from '../src/wallet/scan-cursor';
import { mockSnapshots } from '../src/api/mock-snapshots';

describe('home and mint result privacy', () => {
  it('masks both the pending ZSAT amount and voucher count', () => {
    expect(visiblePendingClaimDetails({ amount: '1,000.5', vouchers: '7' }, false))
      .toEqual({ amount: '••••••', vouchers: '••••••' });
  });

  it('counts only mint entitlements including previously claimed mints', () => {
    const cursor = emptyScanCursor();
    cursor.entitlements = [
      { entitlementIds: ['a'], height: 1, mintKeyIndex: 0 },
      { entitlementIds: ['b'], height: 2, mintKeyIndex: 1 },
      { entitlementIds: ['reward'], height: 3 },
    ];
    cursor.claims = [{ id: 'a', height: 4 }];
    expect(mintShareCountFromCursor(cursor)).toBe(2);
  });

  it('shows a masked mint share and a claim action only for pending claims', () => {
    const props = { locale: 'en' as const, t: (key: string) => key, snapshot: mockSnapshots.premarket,
      soldShares: 20, onNavigate: () => {}, hasShare: true, shareAmount: '••••••' };
    const noPending = MintEndedSummary({ ...props, connected: false });
    const pending = MintEndedSummary({ ...props, connected: true });
    const children = (node: VNode) => node.props.children as VNode[];
    expect(children(noPending).filter((child) => child.type === 'button')).toHaveLength(0);
    expect(children(pending).filter((child) => child.type === 'button')).toHaveLength(1);
    const share = children(noPending).find((child) => (child.props as { class?: string }).class === 'fee-row'
      && children(child)[0].props.children === 'mint.yourShare');
    expect(children(share!)[1].props.children).toBe('••••••');
  });
});
