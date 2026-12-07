import { describe, expect, it } from 'vitest';
import type { TransactionKind, TransactionSummary } from '../src/api/types';
import { checkMockTransactionSummary } from '../src/api/mock-transaction-checks';
import { createVoucherBuySummary } from '../src/wallet/voucher-buy';

function checkInput(
  kind: TransactionKind,
  summary: TransactionSummary,
  overrides: Partial<Parameters<typeof checkMockTransactionSummary>[0]> = {},
) {
  return checkMockTransactionSummary({
    kind,
    summary,
    voucherBalance: 3n,
    availableZsat: 10_000n,
    stage: 'market',
    marketErrorCode: null,
    ...overrides,
  });
}

function emptySummary(kind: TransactionKind): TransactionSummary {
  return { kind, outputs: [], networkFeeSats: 0n, burnSats: 0n };
}

describe('mock transaction checks', () => {
  it('returns the specific market BUY error code and message key', () => {
    expect(checkInput('buy', emptySummary('buy'), { marketErrorCode: 'MOCK_INVALID_BUY' })).toEqual({
      code: 'MOCK_INVALID_BUY',
      messageKey: 'market.invalidBuy',
    });
  });

  it('returns the specific insufficient listing balance error', () => {
    expect(checkInput('list', emptySummary('list'), {
      marketErrorCode: 'MOCK_INSUFFICIENT_ZSAT_FOR_LISTING',
    })).toEqual({
      code: 'MOCK_INSUFFICIENT_ZSAT_FOR_LISTING',
      messageKey: 'market.insufficientListBalance',
    });
  });

  it('returns the voucher transfer balance error code', () => {
    const summary: TransactionSummary = {
      kind: 'voucher-transfer',
      outputs: [{
        destination: 'recipient',
        destinationKind: 'label',
        amount: 2n,
        unit: 'vouchers',
        purpose: 'Voucher transfer',
      }],
      networkFeeSats: 0n,
      burnSats: 0n,
      voucherDebitCount: 0n,
      voucherTransferCount: 2n,
    };
    expect(checkInput('voucher-transfer', summary, { voucherBalance: 1n })).toEqual({
      code: 'MOCK_INSUFFICIENT_VOUCHERS',
      messageKey: 'wallet.voucherTransferInsufficient',
    });
  });

  it('rejects a malformed voucher transfer with the invalid summary code', () => {
    const summary: TransactionSummary = {
      ...emptySummary('voucher-transfer'),
      voucherDebitCount: 0n,
      voucherTransferCount: 1n,
      outputs: [{
        destination: 'recipient',
        destinationKind: 'label',
        amount: 2n,
        unit: 'vouchers',
        purpose: 'Voucher transfer',
      }],
    };
    expect(checkInput('voucher-transfer', summary)).toEqual({
      code: 'MOCK_INVALID_SUMMARY',
      messageKey: 'transaction.invalidSummary',
    });
  });

  it('allows a valid voucher purchase after minting and rejects it during mint', () => {
    const summary = createVoucherBuySummary(5, 1_200n, 'wallet', 'Payment', 'Vouchers');
    if (!summary) throw new Error('Expected a valid five-voucher purchase summary.');

    expect(checkInput('voucher-buy', summary)).toBeNull();
    expect(checkInput('voucher-buy', summary, { stage: 'mint' })).toEqual({
      code: 'MOCK_INVALID_SUMMARY',
      messageKey: 'transaction.invalidSummary',
    });
  });
});
