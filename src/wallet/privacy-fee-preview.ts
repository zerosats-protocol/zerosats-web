import { estimateTxVsize, previewFees } from 'zerosats-validator/consensus/browser';

export function previewVoucherRequirement(
  operation: 'TRANSFER' | 'LIST',
  feeRateSatPerVb: number,
  params: { lotCount?: number } = {},
): bigint {
  // The node charges for both phases (commit and reveal), like its /relay/quote.
  const size = estimateTxVsize(operation, params).totalVsize;
  const result = previewFees({
    operation,
    feeRateSatVb: feeRateSatPerVb,
    estimatedVsize: size,
    ...(operation === 'LIST' ? { privacyMode: 'full_private' as const, lots: placeholderLots(params.lotCount) } : {}),
  });
  if (typeof result.requiredVouchers !== 'number' || !Number.isSafeInteger(result.requiredVouchers)) {
    throw new TypeError('Validator fee preview did not return a valid requiredVouchers value.');
  }
  return BigInt(result.requiredVouchers);
}

// The LIST voucher count depends on the lot count only (fees plus 330 anchor sats per lot), not on lot values.
function placeholderLots(lotCount = 1) {
  return Array.from({ length: lotCount }, () => ({ valueAtomic: '1', unitPriceSats: 1 }));
}
