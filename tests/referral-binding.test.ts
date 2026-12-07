import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setWalletNetwork } from 'zerosats-validator/wallet-browser';
import { loadWalletBrowser } from '../src/wallet/wallet-browser-loader';

const { decodeReferralCode, bitcoinAddressToScriptHex } = vi.hoisted(() => ({
  decodeReferralCode: vi.fn(),
  bitcoinAddressToScriptHex: vi.fn(),
}));
vi.mock('zerosats-validator/consensus/browser', () => ({
  decodeReferralCode: (...args: unknown[]) => decodeReferralCode(...args),
  bitcoinAddressToScriptHex: (...args: unknown[]) => bitcoinAddressToScriptHex(...args),
}));
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: () => import('zerosats-validator/wallet-browser'),
}));

import { checkReferralBinding, shouldBlockReferralBinding } from '../src/referral/referral-binding';

describe('referral binding status', () => {
  const scriptHex = '001122';
  const bindingKey = '26320e0ae7028efb6bf710654a0ed53cfcae1e5ca1e7f69d8a9dce02cfac2960';

  beforeEach(() => {
    vi.clearAllMocks();
    decodeReferralCode.mockReturnValue({ ownerPk: 'aa' });
    bitcoinAddressToScriptHex.mockReturnValue(scriptHex);
    setWalletNetwork('regtest');
  });

  it.each([
    ['001122', '26320e0ae7028efb6bf710654a0ed53cfcae1e5ca1e7f69d8a9dce02cfac2960'],
    ['51200000000000000000000000000000000000000000000000000000000000000000',
      'ea2c643011fc3cf7895d7173609e66d68bea244e6fde47d55fef285f53e69c67'],
    ['76a914111111111111111111111111111111111111111188ac',
      'e2f6c234985456932db846b2bf1a2fed2cb98b5b0f246f30711ea6148a76860e'],
  ])('matches the legacy binding key byte for byte for script %s', async (script, expected) => {
    const { referralBindingKeyFromScriptHex } = await loadWalletBrowser();
    expect(referralBindingKeyFromScriptHex(script)).toBe(expected);
    bitcoinAddressToScriptHex.mockReturnValue(script);
    expect(await checkReferralBinding('address', 'code', [[expected, 'aa']], 'regtest'))
      .toBe('same-referrer');
  });

  it('uses the SHA-256 script key to find the matching binding', async () => {
    expect(await checkReferralBinding('address', 'code', new Map([[bindingKey, 'aa']]), 'regtest'))
      .toBe('same-referrer');
  });

  it('returns unbound when the script key has no entry', async () => {
    expect(await checkReferralBinding('address', 'code', new Map(), 'regtest')).toBe('unbound');
  });

  it('recognizes the same referrer', async () => {
    expect(await checkReferralBinding('address', 'code', new Map([[bindingKey, 'AA']]), 'regtest'))
      .toBe('same-referrer');
  });

  it('recognizes a different referrer', async () => {
    expect(await checkReferralBinding('address', 'code', new Map([[bindingKey, 'bb']]), 'regtest'))
      .toBe('other-referrer');
  });

  it('recognizes a different referrer in object bindings', async () => {
    expect(await checkReferralBinding('address', 'code', { [bindingKey]: 'bb' }, 'regtest'))
      .toBe('other-referrer');
  });

  it('returns unknown when binding data cannot be read', async () => {
    decodeReferralCode.mockImplementation(() => { throw new Error('unavailable'); });
    expect(await checkReferralBinding('address', 'code', null, 'regtest')).toBe('unknown');
  });

  it('blocks BUY only when a different referrer is already bound', () => {
    expect(shouldBlockReferralBinding('BUY', 'other-referrer')).toBe(true);
    expect(shouldBlockReferralBinding('BUY', 'same-referrer')).toBe(false);
    expect(shouldBlockReferralBinding('MINT', 'other-referrer')).toBe(false);
  });
});
