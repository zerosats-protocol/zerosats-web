import { estimateTxFeeSats } from 'zerosats-validator/consensus/browser';

export type FeeTransaction = 'MINT' | 'CLAIM' | 'LIST' | 'BUY' | 'CANCEL';
export type FeeParameters = { recordCount?: number; lotCount?: number; sellerCount?: number };
export type TransferFeeParameters = { inputCount: number; outputCount: number };

export function estimateNetworkFee(
  type: FeeTransaction,
  params: FeeParameters,
  feeRateSatPerVb: number | null | undefined,
): bigint | null {
  if (feeRateSatPerVb === null || feeRateSatPerVb === undefined
    || !Number.isSafeInteger(feeRateSatPerVb) || feeRateSatPerVb <= 0) return null;
  return estimateTxFeeSats(type, params, feeRateSatPerVb).totalFeeSats;
}

// A CANCEL batch is one transaction per listing (node-market-transactions.ts nodeCancel): the confirmation shows the
// fee of all of them, not of one (Fable review 2026-11-25, audit after C1).
export function estimateCancelNetworkFee(
  selectedLots: ReadonlyArray<{ listingTxid: string }>,
  feeRateSatPerVb: number | null | undefined,
): bigint | null {
  const perCancel = estimateNetworkFee('CANCEL', {}, feeRateSatPerVb);
  const listingCount = new Set(selectedLots.map((lot) => lot.listingTxid)).size;
  return perCancel === null ? null : perCancel * BigInt(Math.max(1, listingCount));
}

export function estimateTransferNetworkFee(
  feeRateSatPerVb: number | null | undefined,
  params: TransferFeeParameters,
): bigint | null {
  if (feeRateSatPerVb === null || feeRateSatPerVb === undefined
    || !Number.isSafeInteger(feeRateSatPerVb) || feeRateSatPerVb <= 0) return null;
  return estimateTxFeeSats('TRANSFER', params, feeRateSatPerVb).totalFeeSats;
}

export function getTransferFeeEstimate(
  feeRateSatPerVb: number | null | undefined,
): { networkFeeSats: bigint | null } {
  // Revealed transfers use the validator's default estimate of 2 inputs and 1 output.
  return {
    networkFeeSats: estimateTransferNetworkFee(
      feeRateSatPerVb,
      { inputCount: 2, outputCount: 1 },
    ),
  };
}

// The P2A marker output is part of what the minter pays; it is 0 until the node reports its amount.
export function getMintTotalSats(
  mintCostSats: bigint, voucherFeeSats: bigint, networkFeeSats: bigint, p2aMarkerSats = 0n,
): bigint {
  return mintCostSats + voucherFeeSats + networkFeeSats + p2aMarkerSats;
}
