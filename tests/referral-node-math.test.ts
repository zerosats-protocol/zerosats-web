import { describe, expect, it } from 'vitest';
import { blocksUntilNextDigest } from '../src/pages/referral-math';
import { ATOMIC_PER_ZSAT, STATUS_DIGEST_INTERVAL_BLOCKS } from 'zerosats-validator/consensus';
import { formatAtomicZsat } from '../src/market/format-atomic-zsat';
import { formatSats } from '../src/market/format-sats';

describe('referral and node display calculations', () => {
  it('formats atomic units as ZSAT using the shared formatter and validator scale', () => {
    expect(formatAtomicZsat((ATOMIC_PER_ZSAT * 2n + 500_000n).toString()))
      .toBe('2.005');
  });

  it('groups sat amounts with the active locale without Number conversion', () => {
    expect(formatSats('1234567', 'en-US')).toBe('1,234,567');
    expect(formatSats('1234567', 'de-DE')).toBe('1.234.567');
  });

  it('returns the exact blocks until the next status digest', () => {
    expect(blocksUntilNextDigest(840_344, STATUS_DIGEST_INTERVAL_BLOCKS)).toBe(40);
    expect(blocksUntilNextDigest(840_240, STATUS_DIGEST_INTERVAL_BLOCKS)).toBe(144);
  });
});
