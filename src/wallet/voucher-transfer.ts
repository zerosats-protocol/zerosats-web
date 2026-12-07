import type { PrivacyPaymentMode } from '../components/PrivacyPaymentSelector';
import type { TransactionSummary } from '../api/types';
import { getTransferFeeEstimate } from '../fees/network-fee';

export type VoucherTransferErrorCode =
  | 'MOCK_INVALID_VOUCHER_TRANSFER'
  | 'MOCK_INSUFFICIENT_VOUCHERS';

export interface VoucherTransferRequest {
  recipient: string;
  amount: bigint;
  mode: PrivacyPaymentMode;
  voucherBalance: bigint;
  voucherDebitCount: bigint | null;
  purpose: string;
  feeRateSatPerVb: number | null | undefined;
}

export function getTransferableVoucherCount(
  voucherBalance: bigint,
  mode: PrivacyPaymentMode,
  voucherDebitCount: bigint | null,
): bigint {
  if (voucherDebitCount === null) return mode === 'full' ? 0n : voucherBalance;
  const reservedVoucherCount = mode === 'full' ? voucherDebitCount : 0n;
  return voucherBalance > reservedVoucherCount ? voucherBalance - reservedVoucherCount : 0n;
}

export function createVoucherTransferSummary(
  request: VoucherTransferRequest,
): TransactionSummary | null {
  const recipient = request.recipient.trim();
  if (request.mode === 'full' && request.voucherDebitCount === null) return null;
  const transferableVoucherCount = getTransferableVoucherCount(
    request.voucherBalance,
    request.mode,
    request.voucherDebitCount,
  );
  const voucherDebitCount = request.voucherDebitCount ?? 0n;
  if (!recipient || request.amount <= 0n || request.amount > transferableVoucherCount) return null;

  const transferFeeEstimate = getTransferFeeEstimate(request.feeRateSatPerVb);
  return {
    kind: 'voucher-transfer',
    outputs: [{
      destination: recipient,
      destinationKind: 'address',
      amount: request.amount,
      unit: 'vouchers',
      purpose: request.purpose,
    }],
    networkFeeSats: transferFeeEstimate.networkFeeSats,
    burnSats: 0n,
    networkFeePayer: request.mode === 'full' ? 'node' : 'wallet',
    voucherDebitCount: request.mode === 'full' ? voucherDebitCount : 0n,
    voucherTransferCount: request.amount,
    voucherTransferRecipient: recipient,
    voucherTransferPrivacyMode: request.mode,
  };
}

export function getVoucherTransferFailure(
  requestedVoucherCount: bigint,
  voucherBalance: bigint,
  mode: PrivacyPaymentMode,
  voucherDebitCount: bigint | null,
): VoucherTransferErrorCode | null {
  if (requestedVoucherCount <= 0n || (voucherDebitCount !== null && voucherDebitCount < 0n)
    || voucherBalance < 0n) {
    return 'MOCK_INVALID_VOUCHER_TRANSFER';
  }
  if (requestedVoucherCount > getTransferableVoucherCount(
    voucherBalance,
    mode,
    voucherDebitCount,
  )) {
    return 'MOCK_INSUFFICIENT_VOUCHERS';
  }
  return null;
}
