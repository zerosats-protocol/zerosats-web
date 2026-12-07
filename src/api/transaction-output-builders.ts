import type { TransactionOutput } from './types';

export function createMintTransactionOutputs(input: {
  treasuryAddress: string | null;
  voucherWalletAddress: string | null;
  notConfiguredLabel: string;
  mintCostSats: bigint;
  voucherFeeSats: bigint;
  mintPurpose: string;
  voucherPurpose: string;
}): TransactionOutput[] {
  return [
    {
      destination: input.treasuryAddress || input.notConfiguredLabel,
      destinationKind: input.treasuryAddress ? 'address' : 'label',
      amount: input.mintCostSats,
      purpose: input.mintPurpose,
    },
    {
      destination: input.voucherWalletAddress || input.notConfiguredLabel,
      destinationKind: input.voucherWalletAddress ? 'address' : 'label',
      amount: input.voucherFeeSats,
      purpose: input.voucherPurpose,
    },
  ];
}

export function createClaimTransactionOutput(
  destinationLabel: string,
  amountZsat: bigint,
  purpose: string,
): TransactionOutput {
  return {
    destination: destinationLabel,
    destinationKind: 'label',
    amount: amountZsat,
    unit: 'ZSAT',
    purpose,
  };
}

export function createTransferTransactionOutput(
  destinationAddress: string,
  amountZsat: bigint,
  purpose: string,
): TransactionOutput {
  return {
    destination: destinationAddress,
    destinationKind: 'address',
    amount: amountZsat,
    unit: 'ZSAT',
    purpose,
  };
}

// The exact total of a CLAIM batch, which the CLAIM must claim (claim-confirmed-terms.ts); none when a record does
// not carry its exact amount (the example data).
export function exactClaimAmount(records: ReadonlyArray<{ amountAtomic?: bigint }>): { claimAmountAtomic?: bigint } {
  if (records.some((record) => record.amountAtomic === undefined)) return {};
  return { claimAmountAtomic: records.reduce((total, record) => total + (record.amountAtomic ?? 0n), 0n) };
}
