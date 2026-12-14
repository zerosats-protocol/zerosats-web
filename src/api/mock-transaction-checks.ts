import { wholeZsatToAtomic } from '../market/atomic-zsat';
import type { NetworkStage } from '../node/snapshot-types';
import { isValidVoucherBuySummary } from '../wallet/voucher-buy';
import { getVoucherTransferFailure } from '../wallet/voucher-transfer';
import type { TransactionKind, TransactionSummary } from './types';
import { sumOutputAmount } from './summary-totals';

export interface MockTransactionCheckInput {
  kind: TransactionKind;
  summary: TransactionSummary;
  voucherBalance: bigint;
  availableZsat: bigint;
  stage: NetworkStage;
  marketErrorCode: string | null;
}

export interface MockTransactionCheckFailure {
  code: string;
  messageKey: string;
}

export function checkMockTransactionSummary(
  input: MockTransactionCheckInput,
): MockTransactionCheckFailure | null {
  if (input.marketErrorCode) {
    return {
      code: input.marketErrorCode,
      messageKey: getMarketErrorMessageKey(input.marketErrorCode),
    };
  }

  const voucherDebitCount = input.summary.voucherDebitCount ?? 0n;
  const voucherTransferCount = input.summary.voucherTransferCount ?? 0n;
  const voucherTransferError = input.kind === 'voucher-transfer'
    ? getVoucherTransferFailure(
      voucherTransferCount,
      input.voucherBalance,
      voucherDebitCount > 0n ? 'full' : 'semi',
      voucherDebitCount,
    )
    : null;
  if (voucherTransferError) {
    return {
      code: voucherTransferError,
      messageKey: voucherTransferError === 'MOCK_INSUFFICIENT_VOUCHERS'
        ? 'wallet.voucherTransferInsufficient'
        : 'wallet.voucherTransferInvalid',
    };
  }

  if (hasInvalidSummary(input, voucherDebitCount, voucherTransferCount)) {
    return { code: 'MOCK_INVALID_SUMMARY', messageKey: 'transaction.invalidSummary' };
  }
  return null;
}

function hasInvalidSummary(
  input: MockTransactionCheckInput,
  voucherDebitCount: bigint,
  voucherTransferCount: bigint,
): boolean {
  const transferAmountAtomic = sumOutputAmount(input.summary, 'ZSAT');
  const voucherOutputCount = sumOutputAmount(input.summary, 'vouchers');
  const insufficientDemoBalance = input.kind === 'transfer'
    && transferAmountAtomic > wholeZsatToAtomic(input.availableZsat);
  return (input.summary.networkFeeSats !== null && input.summary.networkFeeSats < 0n)
    || input.summary.burnSats < 0n
    || voucherDebitCount < 0n
    || (input.kind !== 'voucher-transfer' && voucherDebitCount > input.voucherBalance)
    || insufficientDemoBalance
    || (input.kind === 'voucher-transfer' && (
      voucherOutputCount !== voucherTransferCount
      || input.summary.outputs.some((output) => output.unit !== 'vouchers')
    ))
    || (input.kind === 'voucher-buy' && !isValidVoucherBuySummary(input.summary, input.stage))
    || input.summary.outputs.some((output) => output.amount < 0n || !output.purpose);
}

function getMarketErrorMessageKey(errorCode: string): string {
  if (errorCode === 'MOCK_INVALID_BUY') return 'market.invalidBuy';
  if (errorCode === 'MOCK_INSUFFICIENT_ZSAT_FOR_LISTING') return 'market.insufficientListBalance';
  return 'market.invalidListing';
}
