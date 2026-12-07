import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const delayed = vi.hoisted(() => ({
  load: vi.fn(async () => ({ UNSTAKE_DELAY_BLOCKS: 2016 })),
  effect: null as null | (() => void | (() => void)),
  setBlocks: vi.fn(),
}));

vi.mock('preact/hooks', () => ({
  useState: () => [null, delayed.setBlocks],
  useEffect: (effect: () => void | (() => void)) => { delayed.effect = effect; },
}));
vi.mock('../src/wallet/wallet-browser-loader', () => ({ loadWalletBrowser: delayed.load }));

import { useUnstakeDelay } from '../src/node/unstake-delay';

describe('unstake delay loading', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    delayed.load.mockClear();
    delayed.setBlocks.mockClear();
  });

  afterEach(() => vi.useRealTimers());

  it('does not load the wallet browser on mount and loads it when unstake details expand', async () => {
    useUnstakeDelay('en', false);
    const cleanup = delayed.effect?.();
    expect(delayed.load).toHaveBeenCalledTimes(0);

    cleanup?.();
    useUnstakeDelay('en', true);
    delayed.effect?.();
    await Promise.resolve();
    expect(delayed.load).toHaveBeenCalledTimes(1);
    expect(delayed.setBlocks).toHaveBeenCalledWith(2016);
  });

  it('loads during idle fallback after two seconds', async () => {
    useUnstakeDelay('en', false);
    delayed.effect?.();
    expect(delayed.load).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(1999);
    expect(delayed.load).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(delayed.load).toHaveBeenCalledTimes(1);
  });
});
