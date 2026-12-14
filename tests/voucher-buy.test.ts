import { describe, expect, it } from 'vitest';
import { VOUCHER_PRICE_SATS } from 'zerosats-validator/consensus/params';
import {
  createVoucherBuySummary,
  isValidVoucherBuySummary,
} from '../src/wallet/voucher-buy';

describe('voucher purchase summary', () => {
  it('uses the validator price and exposes both payment and voucher count', () => {
    const summary = createVoucherBuySummary(5, 1_200n, 'Protocol-designated privacy voucher wallet',
      'Voucher payment', 'Privacy vouchers');

    expect(VOUCHER_PRICE_SATS).toBe(5_000n);
    expect(summary).toMatchObject({
      kind: 'voucher-buy',
      networkFeeSats: 1_200n,
      burnSats: 0n,
      outputs: [
        { amount: 25_000n, unit: 'sats', destination: 'protocol-voucher-wallet' },
        { amount: 5n, unit: 'vouchers', destination: 'protocol-voucher-wallet' },
      ],
    });
    expect(summary).not.toBeNull();
    if (!summary) throw new Error('Expected a valid five-voucher purchase summary.');
    expect(isValidVoucherBuySummary(summary, 'market')).toBe(true);
    expect(isValidVoucherBuySummary(summary, 'mint')).toBe(false);
    expect(isValidVoucherBuySummary({ ...summary, outputs: [
      summary.outputs[0],
      { ...summary.outputs[1], amount: 6n, unit: 'vouchers' },
    ] }, 'market')).toBe(false);
  });

  it('accepts the minimum and maximum voucher counts', () => {
    const minimumSummary = createVoucherBuySummary(1, 100n, 'wallet', 'payment', 'vouchers');
    const maximumSummary = createVoucherBuySummary(100, 100n, 'wallet', 'payment', 'vouchers');

    expect(minimumSummary?.outputs[0]?.amount).toBe(5_000n);
    expect(minimumSummary?.outputs[1]?.amount).toBe(1n);
    expect(maximumSummary?.outputs[0]?.amount).toBe(500_000n);
    expect(maximumSummary?.outputs[1]?.amount).toBe(100n);
  });

  it.each([0, 101, 1.5, Number.NaN])('rejects an invalid voucher count: %s', (count) => {
    expect(createVoucherBuySummary(count, 1_200n, 'wallet', 'payment', 'vouchers')).toBeNull();
  });

  it('rejects an unavailable or negative network fee', () => {
    expect(createVoucherBuySummary(1, null, 'wallet', 'payment', 'vouchers')).toBeNull();
    expect(createVoucherBuySummary(1, -1n, 'wallet', 'payment', 'vouchers')).toBeNull();
  });
});
