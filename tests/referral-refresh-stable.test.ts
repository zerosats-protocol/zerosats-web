import { beforeEach, describe, expect, it, vi } from 'vitest';

// Founder feedback 11-04: the referral page showed stale or empty content around a refresh. The fix (85b2986) keeps the
// shown code while a network snapshot refresh re-reads it, and clears it only when the wallet changes. This runs the
// real hook through a minimal hook runner, since unit tests have no DOM.
const runner = vi.hoisted(() => {
  const state = {
    slots: [] as unknown[],
    effectDeps: [] as (readonly unknown[] | undefined)[],
    cleanups: [] as ((() => void) | undefined)[],
    pending: [] as (() => void)[],
    index: 0,
  };
  const changed = (previous: readonly unknown[] | undefined, next: readonly unknown[] | undefined) => !previous
    || !next || previous.length !== next.length || previous.some((value, index) => !Object.is(value, next[index]));
  return {
    state,
    useState<T>(initial: T) {
      const slot = state.index++;
      if (!(slot in state.slots)) state.slots[slot] = initial;
      return [state.slots[slot] as T, (next: T) => { state.slots[slot] = next; }] as const;
    },
    useRef<T>(initial: T) {
      const slot = state.index++;
      if (!(slot in state.slots)) state.slots[slot] = { current: initial };
      return state.slots[slot] as { current: T };
    },
    useEffect(effect: () => void | (() => void), deps?: readonly unknown[]) {
      const slot = state.index++;
      if (!changed(state.effectDeps[slot], deps)) return;
      state.effectDeps[slot] = deps;
      state.pending.push(() => {
        state.cleanups[slot]?.();
        state.cleanups[slot] = effect() ?? undefined;
      });
    },
    render<T>(hook: () => T): T {
      state.index = 0;
      const result = hook();
      const effects = state.pending.splice(0);
      effects.forEach((run) => run());
      return result;
    },
  };
});

const wallet = vi.hoisted(() => ({ account: { address: 'tb1p-first', publicKeyHex: '02'.padEnd(66, 'a') } }));
const loader = vi.hoisted(() => ({ calls: 0, resolve: [] as ((selection: { code: string }) => void)[] }));

vi.mock('preact/hooks', () => ({ useState: runner.useState, useRef: runner.useRef, useEffect: runner.useEffect }));
vi.mock('../src/api/node-data-source', () => ({ isNodeDataSource: true }));
vi.mock('../src/wallet/node-wallet', () => ({ getNodeWallet: () => ({ account: wallet.account }) }));
vi.mock('../src/referral/load-own-referral-code', () => ({
  loadOwnReferralCode: () => new Promise((resolve) => {
    loader.calls += 1;
    loader.resolve.push(resolve);
  }),
}));

const { useSelectedOwnReferralCode } = await import('../src/referral/use-selected-own-referral-code');

// The hook imports the loader on demand, so a read starts a few ticks after the effect runs.
async function loaderCalled(times: number) {
  await vi.waitFor(() => expect(loader.calls).toBe(times));
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  runner.state.slots = [];
  runner.state.effectDeps = [];
  runner.state.cleanups = [];
  loader.calls = 0;
  loader.resolve = [];
  wallet.account = { address: 'tb1p-first', publicKeyHex: '02'.padEnd(66, 'a') };
});

describe('own referral code across a refresh', () => {
  it('keeps the shown code while a snapshot refresh re-reads it', async () => {
    expect(runner.render(() => useSelectedOwnReferralCode(true, 0))).toEqual({ code: '', loading: false, error: false });
    expect(runner.render(() => useSelectedOwnReferralCode(true, 0))).toEqual({ code: '', loading: true, error: false });
    await loaderCalled(1);
    loader.resolve[0]({ code: 'tzref1first' });
    await settle();
    expect(runner.render(() => useSelectedOwnReferralCode(true, 0)))
      .toMatchObject({ code: 'tzref1first', loading: false, error: false });

    // A new block bumps dataVersion: the code stays on screen while it is read again.
    runner.render(() => useSelectedOwnReferralCode(true, 1));
    expect(runner.render(() => useSelectedOwnReferralCode(true, 1)))
      .toMatchObject({ code: 'tzref1first', loading: false, error: false });
    await loaderCalled(2);
    loader.resolve[1]({ code: 'tzref1first' });
    await settle();
    expect(runner.render(() => useSelectedOwnReferralCode(true, 1)))
      .toMatchObject({ code: 'tzref1first', loading: false });
  });

  it('clears the code when another wallet connects, so one wallet never shows the other wallet\'s code', async () => {
    runner.render(() => useSelectedOwnReferralCode(true, 0));
    await loaderCalled(1);
    loader.resolve[0]({ code: 'tzref1first' });
    await settle();
    expect(runner.render(() => useSelectedOwnReferralCode(true, 0))).toMatchObject({ code: 'tzref1first' });

    wallet.account = { address: 'tb1p-second', publicKeyHex: '03'.padEnd(66, 'b') };
    runner.render(() => useSelectedOwnReferralCode(true, 1));
    expect(runner.render(() => useSelectedOwnReferralCode(true, 1)))
      .toEqual({ code: '', loading: true, error: false });
  });
});
