export function requirePositiveTransferAmount(amountAtomic: bigint): void {
  if (amountAtomic <= 0n) {
    throw Object.assign(new RangeError('TRANSFER amount must be positive'), { code: 'TRANSFER_AMOUNT_INVALID' });
  }
}
