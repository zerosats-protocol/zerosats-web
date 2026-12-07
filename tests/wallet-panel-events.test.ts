import { describe, expect, it } from 'vitest';
import { closeWalletPanelOnOutsidePointer, closeWalletPanelOnEscape } from '../src/components/wallet-panel-events';

describe('wallet panel dismissal', () => {
  it('closes for a pointer outside the control and stays open for a pointer inside', () => {
    const inside = {} as Node;
    const outside = {} as Node;
    const control = { contains: (target: Node) => target === inside };
    let closeCount = 0;
    const close = () => { closeCount += 1; };

    closeWalletPanelOnOutsidePointer(inside, control, close);
    expect(closeCount).toBe(0);
    closeWalletPanelOnOutsidePointer(outside, control, close);
    expect(closeCount).toBe(1);
  });

  it('closes on Escape and leaves other keys alone', () => {
    let closeCount = 0;
    const close = () => { closeCount += 1; };

    closeWalletPanelOnEscape('Enter', close);
    expect(closeCount).toBe(0);
    closeWalletPanelOnEscape('Escape', close);
    expect(closeCount).toBe(1);
  });

  it('keeps the panel open for pointers in a dialog or transaction status', () => {
    const control = { contains: () => false };
    let closeCount = 0;
    for (const selector of ['[role="dialog"]', '.modal-backdrop', '.transaction-toast']) {
      const target = { closest: (query: string) => query.includes(selector) ? {} : null } as unknown as Node;
      closeWalletPanelOnOutsidePointer(target, control, () => { closeCount += 1; });
    }
    expect(closeCount).toBe(0);
  });
});
