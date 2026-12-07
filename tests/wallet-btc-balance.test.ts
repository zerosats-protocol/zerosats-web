import { describe, expect, it } from 'vitest';
import { parseProviderBalance } from '../src/wallet/btc-balance';

describe('provider BTC balance', () => {
  it('accepts integer satoshis and keeps confirmed and unconfirmed values separate', () => {
    expect(parseProviderBalance({ confirmed: 5000, unconfirmed: 200, total: 5200 }))
      .toEqual({ confirmedSats: 5000n, unconfirmedSats: 200n, totalSats: 5200n });
  });

  it.each([NaN, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])('rejects invalid satoshi values', (value) => {
    expect(() => parseProviderBalance({ confirmed: value, unconfirmed: 0, total: 0 })).toThrow();
  });
});
