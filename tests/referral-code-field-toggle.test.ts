import { describe, expect, it, vi } from 'vitest';
import { ReferralCodeField } from '../src/components/ReferralCodeField';

describe('referral code field open state', () => {
  it('reports the native toggle so a parent re-render keeps the field open', () => {
    const onOpenChange = vi.fn();
    const details = ReferralCodeField({ t: (key) => key, onOpenChange });
    const onToggle = (details.props as { onToggle: (event: { currentTarget: { open: boolean } }) => void }).onToggle;
    onToggle({ currentTarget: { open: true } });
    onToggle({ currentTarget: { open: false } });
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  });
});
