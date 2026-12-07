import { beforeEach, describe, expect, it } from 'vitest';
import {
  getWalletSession,
  isWalletConnected,
  setWalletSession,
  setWalletConnected,
  subscribeToWalletConnection,
  subscribeToCurrentWalletConnection,
  isWalletConnectionPending,
  setWalletConnectionPending,
  subscribeToCurrentWalletConnectionPending,
} from '../src/wallet/wallet-connection-state';

describe('wallet connection state', () => {
  beforeEach(() => setWalletConnected(false));

  it('publishes connection progress and replays its current value', () => {
    const values: boolean[] = [];
    setWalletConnectionPending(true);
    const unsubscribe = subscribeToCurrentWalletConnectionPending((value) => values.push(value));
    setWalletConnectionPending(false);

    expect(isWalletConnectionPending()).toBe(false);
    expect(values).toEqual([true, false]);
    unsubscribe();
  });

  it('publishes connected and disconnected display states to subscribers', () => {
    const values: boolean[] = [];
    const unsubscribe = subscribeToWalletConnection((connected) => values.push(connected));

    setWalletConnected(true);
    expect(isWalletConnected()).toBe(true);
    setWalletConnected(false);
    expect(isWalletConnected()).toBe(false);
    unsubscribe();

    expect(values).toEqual([true, false]);
  });

  it('keeps the connected Bitcoin account in memory and clears it on disconnect', () => {
    setWalletSession({ kind: 'extension', bitcoinAddress: 'bc1p-test-account' });
    expect(getWalletSession()).toEqual({ kind: 'extension', bitcoinAddress: 'bc1p-test-account' });
    expect(isWalletConnected()).toBe(true);

    setWalletConnected(false);
    expect(getWalletSession()).toBeNull();
  });

  it('replays a connection made between the initial read and subscription', () => {
    const initial = isWalletConnected();
    setWalletConnected(true);
    const values: boolean[] = [];
    const unsubscribe = subscribeToCurrentWalletConnection((value) => values.push(value));

    expect(initial).toBe(false);
    expect(values).toEqual([true]);
    unsubscribe();
  });

  it('replays a disconnection made between the initial read and subscription', () => {
    setWalletConnected(true);
    const initial = isWalletConnected();
    setWalletConnected(false);
    const values: boolean[] = [];
    const unsubscribe = subscribeToCurrentWalletConnection((value) => values.push(value));

    expect(initial).toBe(true);
    expect(values).toEqual([false]);
    unsubscribe();
  });
});
