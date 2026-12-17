import { describe, expect, it } from 'vitest';
import { estimateTxVsize } from 'zerosats-validator/consensus/browser';
import {
  getRequiredVouchers,
  isPrivacyPaymentModeAvailable,
  needsPrivacyPaymentChoice,
  selectPrivacyPaymentMode,
} from '../src/wallet/privacy-payment-mode';

describe('shared privacy payment mode selection', () => {
  it('selects semi-privacy in production even when full is preferred', () => {
    expect(selectPrivacyPaymentMode('full', false, 1n, 1n, 'TRANSFER', 'regtest')).toBe('semi');
  });

  it('uses full privacy only when the validator rule and voucher balance allow it', () => {
    expect(selectPrivacyPaymentMode('auto', true, 0n, 1n, 'TRANSFER', 'regtest')).toBe('semi');
    expect(selectPrivacyPaymentMode('auto', true, 1n, 1n, 'TRANSFER', 'regtest')).toBe('full');
  });

  it('keeps full privacy closed on the rehearsal, as on mainnet', () => {
    for (const network of ['mainnet', 'rehearsal'] as const) {
      for (const operation of ['TRANSFER', 'LIST'] as const) {
        expect(isPrivacyPaymentModeAvailable(operation, network, 'full')).toBe(false);
        expect(selectPrivacyPaymentMode('full', true, 9n, 1n, operation, network)).toBe('semi');
        expect(needsPrivacyPaymentChoice('full', true, 0n, 1n, operation, network)).toBe(false);
      }
    }
  });

  it('uses the validator preview voucher count for transfer fees', () => {
    expect(getRequiredVouchers('TRANSFER', 20)).toBe(3n);
  });

  it('falls back to semi-privacy when the balance cannot cover the formula result', () => {
    const voucherRequirement = getRequiredVouchers('TRANSFER', 20);
    expect(selectPrivacyPaymentMode('auto', true, 2n, voucherRequirement, 'TRANSFER', 'regtest')).toBe('semi');
    expect(selectPrivacyPaymentMode('auto', true, 3n, voucherRequirement, 'TRANSFER', 'regtest')).toBe('full');
  });

  it('estimates the LIST voucher count from both phases and the lot count, like the node quote', () => {
    // max(1, ceil((commit and reveal fee + 330 sats per lot) / 4000)) with the validator's size estimate.
    for (const lotCount of [1, 2, 5]) {
      const { totalVsize } = estimateTxVsize('LIST', { lotCount });
      const expected = BigInt(Math.max(1, Math.ceil((Math.ceil(totalVsize * 20) + 330 * lotCount) / 4000)));
      expect(getRequiredVouchers('LIST', 20, { lotCount })).toBe(expected);
    }
    expect(getRequiredVouchers('LIST', 20, { lotCount: 1 })).toBe(4n);
    const listVoucherRequirement = getRequiredVouchers('LIST', 20, { lotCount: 1 });
    expect(selectPrivacyPaymentMode('auto', true, 3n, listVoucherRequirement, 'LIST', 'regtest')).toBe('semi');
    expect(selectPrivacyPaymentMode('auto', true, 4n, listVoucherRequirement, 'LIST', 'regtest')).toBe('full');
    expect(selectPrivacyPaymentMode('auto', true, 4n, listVoucherRequirement, 'LIST', 'mainnet')).toBe('semi');
  });

  it('charges TRANSFER for both phases', () => {
    const { totalVsize } = estimateTxVsize('TRANSFER', {});
    expect(getRequiredVouchers('TRANSFER', 20)).toBe(BigInt(Math.max(1, Math.ceil(Math.ceil(totalVsize * 20) / 4000))));
  });

  it('does not select full privacy or expose a voucher count when the fee rate is unknown', () => {
    const voucherRequirement = getRequiredVouchers('TRANSFER', null);
    expect(voucherRequirement).toBeNull();
    expect(selectPrivacyPaymentMode('full', true, 5n, voucherRequirement, 'TRANSFER', 'regtest')).toBe('semi');
  });

  it.each([
    ['regtest', 'TRANSFER', true],
    ['signet', 'TRANSFER', true],
    ['mainnet', 'TRANSFER', false],
    ['regtest', 'LIST', false],
    ['signet', 'LIST', false],
    ['mainnet', 'LIST', false],
  ] as const)('gates full-privacy %s %s as %s', (network, operation, expected) => {
    expect(isPrivacyPaymentModeAvailable(operation, network, 'full')).toBe(expected);
    expect(isPrivacyPaymentModeAvailable(operation, network, 'semi')).toBe(true);
  });

  it('returns no voucher quote when the validator rejects a nonpositive fee rate', () => {
    expect(getRequiredVouchers('TRANSFER', 0)).toBeNull();
  });

  it('asks the holder instead of downgrading when full privacy lacks vouchers', () => {
    expect(needsPrivacyPaymentChoice('auto', true, 2n, 3n, 'TRANSFER', 'regtest')).toBe(true);
    expect(needsPrivacyPaymentChoice('full', true, 2n, 3n, 'TRANSFER', 'regtest')).toBe(true);
    expect(needsPrivacyPaymentChoice('auto', true, 3n, 3n, 'TRANSFER', 'regtest')).toBe(false);
    expect(needsPrivacyPaymentChoice('auto', true, 20n, 1n, 'LIST', 'signet')).toBe(false);
    expect(needsPrivacyPaymentChoice('auto', true, 5n, null, 'TRANSFER', 'regtest')).toBe(true);
  });

  it('needs no choice once the holder chose to pay with their own BTC or full privacy is not offered', () => {
    expect(needsPrivacyPaymentChoice('semi', true, 0n, 3n, 'TRANSFER', 'regtest')).toBe(false);
    expect(needsPrivacyPaymentChoice('auto', true, 0n, 3n, 'TRANSFER', 'signet')).toBe(true);
    expect(needsPrivacyPaymentChoice('auto', true, 0n, 3n, 'LIST', 'regtest')).toBe(true);
    expect(needsPrivacyPaymentChoice('auto', true, 0n, 3n, 'LIST', 'mainnet')).toBe(false);
    expect(needsPrivacyPaymentChoice('auto', false, 0n, 3n, 'TRANSFER', 'regtest')).toBe(false);
  });
});
