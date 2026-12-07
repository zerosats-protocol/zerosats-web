import { describe, expect, it } from 'vitest';
import { getBalanceShortfall } from '../src/wallet/balance-shortfall';

describe('wallet balance shortfall', () => {
  it('returns the exact ZSAT deficit and zero when covered or still loading', () => {
    expect(getBalanceShortfall(5_000n, 900n)).toBe(4_100n);
    expect(getBalanceShortfall(900n, 900n)).toBe(0n);
    expect(getBalanceShortfall(800n, 900n)).toBe(0n);
    expect(getBalanceShortfall(5_000n, null)).toBe(0n);
    expect(getBalanceShortfall(null, 900n)).toBe(0n);
  });
});
