import { describe, expect, it } from 'vitest';
import { accountBalanceText } from '../src/wallet/account-balance-text';

describe('wallet account balance visibility', () => {
  it('masks a loaded balance until the person reveals it', () => {
    expect(accountBalanceText(20_000n, false, 'en', 'sats')).toBe('••••••');
    expect(accountBalanceText(20_000n, true, 'en', 'sats')).toBe('20,000 sats');
  });

  it('does not turn an unavailable balance into zero', () => {
    expect(accountBalanceText(null, true, 'en', 'sats')).toBe('—');
  });

  it('does not leave a blank unit after privacy voucher counts', () => {
    expect(accountBalanceText(3n, true, 'en', '')).toBe('3');
  });
});
