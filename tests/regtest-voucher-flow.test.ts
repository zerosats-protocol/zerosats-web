import { describe, expect, it } from 'vitest';
import { MAX_VOUCHERS_PER_BUY } from 'zerosats-validator/consensus/params';
import { parseVoucherCount } from '../src/wallet/regtest-browser-voucher';

describe('regtest voucher purchase count', () => {
  it('accepts 1 to MAX_VOUCHERS_PER_BUY whole vouchers and nothing else', () => {
    expect(MAX_VOUCHERS_PER_BUY).toBe(100);
    expect(parseVoucherCount(1)).toBe(1);
    expect(parseVoucherCount(5)).toBe(5);
    expect(parseVoucherCount(100)).toBe(100);
    expect(() => parseVoucherCount(0)).toThrow('from 1 to 100');
    expect(() => parseVoucherCount(101)).toThrow('from 1 to 100');
    expect(() => parseVoucherCount(2.5)).toThrow('from 1 to 100');
    expect(() => parseVoucherCount('5')).toThrow('from 1 to 100');
  });
});
