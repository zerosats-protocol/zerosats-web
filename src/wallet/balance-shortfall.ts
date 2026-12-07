export function getBalanceShortfall(
  requestedAmount: bigint | null,
  availableBalance: bigint | null,
): bigint {
  if (requestedAmount === null || availableBalance === null
    || requestedAmount <= availableBalance) return 0n;
  return requestedAmount - availableBalance;
}
