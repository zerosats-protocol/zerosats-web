import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../src/api/mock-api';
import {
  createVoucherTransferSummary,
  getTransferableVoucherCount,
  getVoucherTransferFailure,
} from '../src/wallet/voucher-transfer';
import { getClaimLedger, resetDemoLedger } from '../src/wallet/claim-ledger';
import { ACTIVE_DEMO_ADDRESS } from '../src/node/network';

describe('privacy voucher transfer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetDemoLedger();
  });

  it('calculates the transferable count for semi-privacy and full-privacy boundaries', () => {
    expect(getTransferableVoucherCount(1n, 'semi', 1n)).toBe(1n);
    expect(getTransferableVoucherCount(1n, 'full', 1n)).toBe(0n);
    expect(getTransferableVoucherCount(2n, 'full', 1n)).toBe(1n);
    expect(getTransferableVoucherCount(0n, 'full', 1n)).toBe(0n);
  });

  it('builds voucher-only summaries and rejects invalid or excess amounts', () => {
    const request = {
      recipient: `  ${ACTIVE_DEMO_ADDRESS}  `,
      amount: 2n,
      mode: 'full' as const,
      voucherBalance: 3n,
      voucherDebitCount: 1n,
      purpose: 'Privacy voucher transfer',
      feeRateSatPerVb: 2,
    };
    expect(createVoucherTransferSummary(request)).toEqual({
      kind: 'voucher-transfer',
      outputs: [{
        destination: ACTIVE_DEMO_ADDRESS,
        destinationKind: 'address',
        amount: 2n,
        unit: 'vouchers',
        purpose: 'Privacy voucher transfer',
      }],
      networkFeeSats: 1_116n,
      burnSats: 0n,
      networkFeePayer: 'node',
      voucherDebitCount: 1n,
      voucherTransferCount: 2n,
      voucherTransferRecipient: ACTIVE_DEMO_ADDRESS,
      voucherTransferPrivacyMode: 'full',
    });
    expect(createVoucherTransferSummary({ ...request, amount: 3n })).toBeNull();
    expect(createVoucherTransferSummary({ ...request, recipient: '  ' })).toBeNull();
    expect(createVoucherTransferSummary({ ...request, amount: 0n })).toBeNull();
  });

  it('keeps the validator fee estimate at fee rates above the former cap', () => {
    const summary = createVoucherTransferSummary({
      recipient: ACTIVE_DEMO_ADDRESS,
      amount: 1n,
      mode: 'full',
      voucherBalance: 2n,
      voucherDebitCount: 1n,
      purpose: 'Privacy voucher transfer',
      feeRateSatPerVb: 4,
    });
    expect(summary?.networkFeeSats).toBe(2_232n);
    expect(summary?.voucherDebitCount).toBe(1n);
  });

  it('returns a specific insufficient voucher error code at the balance boundary', () => {
    expect(getVoucherTransferFailure(1n, 1n, 'semi', 1n)).toBeNull();
    expect(getVoucherTransferFailure(4n, 5n, 'full', 1n)).toBeNull();
    expect(getVoucherTransferFailure(5n, 5n, 'full', 1n))
      .toBe('MOCK_INSUFFICIENT_VOUCHERS');
    expect(getVoucherTransferFailure(1n, 1n, 'full', 1n))
      .toBe('MOCK_INSUFFICIENT_VOUCHERS');
    expect(getVoucherTransferFailure(0n, 5n, 'semi', 0n))
      .toBe('MOCK_INVALID_VOUCHER_TRANSFER');
  });

  it('rejects a mock transfer when the ledger lacks the requested voucher count', async () => {
    await mockApi.reset();
    const states = [];
    for await (const state of mockApi.transferVouchers({
      kind: 'voucher-transfer',
      outputs: [{
        destination: ACTIVE_DEMO_ADDRESS,
        destinationKind: 'address',
        amount: 1n,
        unit: 'vouchers',
        purpose: 'Privacy voucher transfer',
      }],
      networkFeeSats: null,
      burnSats: 0n,
      voucherDebitCount: 0n,
      voucherTransferCount: 1n,
    })) states.push(state);
    expect(states).toEqual([{
      status: 'failed',
      reason: {
        code: 'MOCK_INSUFFICIENT_VOUCHERS',
        messageKey: 'wallet.voucherTransferInsufficient',
      },
    }]);
    expect(await mockApi.getVoucherCount()).toBe(0n);
  });

  it('deducts the exact transfer amount and full-privacy fee after mock confirmation', async () => {
    vi.stubGlobal('window', {
      setTimeout(callback: () => void) {
        callback();
        return 1;
      },
    });
    await mockApi.reset();
    const mintStates: string[] = [];
    for await (const state of mockApi.mint({
      kind: 'mint',
      outputs: [],
      networkFeeSats: 0n,
      burnSats: 0n,
    })) mintStates.push(state.status);
    expect(mintStates).toEqual(['signed', 'mempool', 'confirmed']);
    expect(await mockApi.getVoucherCount()).toBe(5n);

    const transferStates: string[] = [];
    for await (const state of mockApi.transferVouchers({
      kind: 'voucher-transfer',
      outputs: [{
        destination: ACTIVE_DEMO_ADDRESS,
        amount: 2n,
        destinationKind: 'address',
        unit: 'vouchers',
        purpose: 'Privacy voucher transfer',
      }],
      networkFeeSats: null,
      burnSats: 0n,
      voucherDebitCount: 1n,
      voucherTransferCount: 2n,
    })) transferStates.push(state.status);
    expect(transferStates).toEqual(['signed', 'mempool', 'confirmed']);
    expect(await mockApi.getVoucherCount()).toBe(2n);
    expect(getClaimLedger().available).toBe(0n);
  });
});
