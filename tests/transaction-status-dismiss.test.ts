import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  scheduleTransactionStatusDismiss,
  TRANSACTION_SUCCESS_DISMISS_MS,
} from '../src/components/TransactionOverlays';

describe('transaction status dismissal', () => {
  afterEach(() => vi.useRealTimers());

  it('dismisses a successful status after the shared duration', () => {
    vi.useFakeTimers();
    let visible = true;
    scheduleTransactionStatusDismiss('confirmed', () => { visible = false; });

    vi.advanceTimersByTime(TRANSACTION_SUCCESS_DISMISS_MS - 1);
    expect(visible).toBe(true);
    vi.advanceTimersByTime(1);
    expect(visible).toBe(false);
  });

  it('keeps a failed status visible until manually dismissed', () => {
    vi.useFakeTimers();
    let visible = true;
    const cleanup = scheduleTransactionStatusDismiss('failed', () => { visible = false; });
    vi.advanceTimersByTime(TRANSACTION_SUCCESS_DISMISS_MS * 2);

    expect(cleanup).toBeUndefined();
    expect(visible).toBe(true);
  });
});
