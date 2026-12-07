import { beforeEach, describe, expect, it, vi } from 'vitest';

const doubles = vi.hoisted(() => ({
  code: 'stored-code',
  walletAddress: 'address-one',
  referralHook: vi.fn(),
  bindingHook: vi.fn((_code: string, _address: string, _network: string) => 'unbound' as const),
  ownHook: vi.fn((_code: string, _network: string) => false),
  walletListener: null as null | (() => void),
  setWalletAddress: vi.fn(),
}));

vi.mock('preact/hooks', () => ({
  useState: (initial: () => string) => [initial(), doubles.setWalletAddress],
  useEffect: (effect: () => void) => { effect(); },
}));
vi.mock('../src/referral/use-referral-code', () => ({
  useReferralCode: (...args: unknown[]) => {
    doubles.referralHook(...args);
    return { code: doubles.code, updateCode: vi.fn() };
  },
}));
vi.mock('../src/referral/use-referral-binding-status', () => ({
  useReferralBindingStatus: (...args: [string, string, 'regtest']) => doubles.bindingHook(...args),
}));
vi.mock('../src/referral/use-own-referral-code', () => ({
  useOwnReferralCode: (...args: [string, 'regtest']) => doubles.ownHook(...args),
}));
vi.mock('../src/wallet/node-wallet', () => ({
  getNodeWallet: () => ({ account: { address: doubles.walletAddress } }),
}));
vi.mock('../src/wallet/wallet-connection-state', () => ({
  subscribeToCurrentWalletValue: (read: () => string, listener: (value: string) => void) => {
    doubles.walletListener = () => listener(read());
    listener(read());
    return () => { doubles.walletListener = null; };
  },
}));

import { useReferralPageState } from '../src/referral/use-referral-page-state';

describe('referral page state', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    doubles.code = 'stored-code';
    doubles.walletAddress = 'address-one';
  });

  it('uses the edited code for both binding and own-code checks from one code state', () => {
    doubles.code = 'edited-code';
    const state = useReferralPageState('regtest');

    expect(state.code).toBe('edited-code');
    expect(doubles.referralHook).toHaveBeenCalledTimes(1);
    expect(doubles.bindingHook).toHaveBeenCalledWith('edited-code', 'address-one', 'regtest');
    expect(doubles.ownHook).toHaveBeenCalledWith('edited-code', 'regtest');
  });

  it('refreshes the checked wallet address when the connection changes', () => {
    useReferralPageState('regtest');
    doubles.walletAddress = 'address-two';
    doubles.walletListener?.();

    expect(doubles.setWalletAddress).toHaveBeenCalledWith('address-two');
  });
});
