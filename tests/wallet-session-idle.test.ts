import { describe, expect, it, vi } from 'vitest';
import {
  isWalletSessionIdle, monitorWalletSessionIdle, WALLET_IDLE_TIMEOUT_MS,
} from '../src/wallet/wallet-session-idle';

describe('wallet session idle limit', () => {
  it('keeps the session at 29 minutes and 59 seconds', () => {
    expect(isWalletSessionIdle(1_000, 1_000 + WALLET_IDLE_TIMEOUT_MS - 1_000)).toBe(false);
  });

  it('clears the session at exactly 30 minutes', () => {
    expect(isWalletSessionIdle(1_000, 1_000 + WALLET_IDLE_TIMEOUT_MS)).toBe(true);
  });

  it('calls teardown only after the idle boundary using an injected clock', () => {
    vi.useFakeTimers();
    const fakeWindow = Object.assign(new EventTarget(), {
      setInterval, clearInterval,
    });
    const fakeDocument = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('document', fakeDocument);
    let currentNow = 1_000;
    const disconnect = vi.fn();
    const stop = monitorWalletSessionIdle(disconnect, () => currentNow);
    try {
      currentNow += WALLET_IDLE_TIMEOUT_MS - 1_000;
      fakeWindow.dispatchEvent(new Event('focus'));
      vi.advanceTimersByTime(60_000);
      expect(disconnect).toHaveBeenCalledTimes(0);
      currentNow += 1_000;
      vi.advanceTimersByTime(60_000);
      expect(disconnect).toHaveBeenCalledTimes(1);
    } finally {
      stop();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
