import { beforeEach, describe, expect, it, vi } from 'vitest';

const { decodeReferralCode } = vi.hoisted(() => ({ decodeReferralCode: vi.fn() }));
vi.mock('zerosats-validator/consensus/browser', () => ({
  decodeReferralCode: (...args: unknown[]) => decodeReferralCode(...args),
}));

import {
  buildReferralShareUrl,
  removeReferralFromUrl,
  clearPendingReferralCode,
  getPendingReferralCode,
  readReferralCodeFromUrl,
  setPendingReferralCode,
} from '../src/referral/pending-referral-code';
import { isOwnReferralCode } from '../src/referral/referral-code';

describe('pending referral code', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
    removeItem: vi.fn((key: string) => { values.delete(key); }),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    values.clear();
    storage.getItem.mockImplementation((key) => values.get(key) ?? null);
    storage.setItem.mockImplementation((key, value) => { values.set(key, value); });
    storage.removeItem.mockImplementation((key) => { values.delete(key); });
    vi.stubGlobal('localStorage', storage);
    decodeReferralCode.mockReturnValue({ ownerPk: 'abcd' });
  });

  it('reads query and path referral URL formats', () => {
    expect(readReferralCodeFromUrl(new URL('https://example.test/?ref=query-code'))).toBe('query-code');
    expect(readReferralCodeFromUrl(new URL('https://example.test/en/referral/path-code'))).toBe('path-code');
  });

  it('reads the referral query and legacy path from hash routes', () => {
    expect(readReferralCodeFromUrl(new URL('https://example.test/#/en/mint?ref=hash-code'))).toBe('hash-code');
    expect(readReferralCodeFromUrl(new URL('https://example.test/#/en/referral/legacy-code')))
      .toBe('legacy-code');
  });

  it('builds share links for pathname and hash routing', () => {
    expect(buildReferralShareUrl('https://example.test', 'en', 'my-code', 'pathname'))
      .toBe('https://example.test/en/mint?ref=my-code');
    expect(buildReferralShareUrl('https://example.test', 'zh-CN', 'my-code', 'hash'))
      .toBe('https://example.test/#/zh-CN/mint?ref=my-code');
  });

  it('builds a market share link for pathname and hash routing', () => {
    expect(buildReferralShareUrl('https://example.test', 'ja', 'tzref1abc', 'pathname', 'market'))
      .toBe('https://example.test/ja/market?ref=tzref1abc');
    expect(buildReferralShareUrl('https://example.test', 'ja', 'tzref1abc', 'hash', 'market'))
      .toBe('https://example.test/#/ja/market?ref=tzref1abc');
  });

  it('removes only the ref parameter from the address, in the query or in the hash route', () => {
    expect(removeReferralFromUrl(new URL('https://example.test/en/market?ref=abc&x=1#top')))
      .toBe('/en/market?x=1#top');
    expect(removeReferralFromUrl(new URL('https://example.test/en/market?ref=abc'))).toBe('/en/market');
    expect(removeReferralFromUrl(new URL('https://example.test/#/en/market?ref=abc&x=1')))
      .toBe('/#/en/market?x=1');
    expect(removeReferralFromUrl(new URL('https://example.test/en/market?x=1'))).toBeNull();
    expect(removeReferralFromUrl(new URL('https://example.test/en/referral/abc'))).toBeNull();
  });

  it('does not store an invalid code', () => {
    decodeReferralCode.mockImplementation(() => { throw new Error('invalid'); });
    expect(setPendingReferralCode('bad-code', 'regtest')).toBe(false);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('survives storage errors and clears a pending code', () => {
    expect(setPendingReferralCode('good-code', 'regtest')).toBe(true);
    expect(getPendingReferralCode('regtest')).toBe('good-code');
    clearPendingReferralCode('regtest');
    expect(getPendingReferralCode('regtest')).toBe('');
    storage.setItem.mockImplementation(() => { throw new Error('blocked'); });
    expect(setPendingReferralCode('good-code', 'regtest')).toBe(false);
    storage.getItem.mockImplementation(() => { throw new Error('blocked'); });
    expect(getPendingReferralCode('regtest')).toBe('');
    storage.removeItem.mockImplementation(() => { throw new Error('blocked'); });
    expect(() => clearPendingReferralCode('regtest')).not.toThrow();
  });

  it('identifies matching and different own referral codes', () => {
    expect(isOwnReferralCode('good-code', 'ABCD', 'regtest')).toBe(true);
    decodeReferralCode.mockReturnValue({ ownerPk: 'ffff' });
    expect(isOwnReferralCode('good-code', 'abcd', 'regtest')).toBe(false);
  });
});
