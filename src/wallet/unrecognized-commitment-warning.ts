export function validateUnrecognizedCommitmentCount(value: unknown): number {
  if (value === undefined) return 0;
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new Error('node scan returned an invalid unrecognized commitment count');
  }
  return value as number;
}

export function unrecognizedCommitmentWarning(
  count: number,
  translate: (key: string) => string,
): string | null {
  return count > 0 ? translate('wallet.unrecognizedCommitments') : null;
}

