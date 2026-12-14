import type { AtomicZsat } from '../market/atomic-zsat';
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
  amountAtomic: AtomicZsat,
  purpose: string,
): TransactionOutput {
  return {
    destination: destinationLabel,
    destinationKind: 'label',
    amount: amountAtomic,
    unit: 'ZSAT',
    purpose,
  };
}

export function createTransferTransactionOutput(
  destinationAddress: string,
  amountAtomic: AtomicZsat,
  purpose: string,
): TransactionOutput {
  return {
    destination: destinationAddress,
    destinationKind: 'address',
    amount: amountAtomic,
    unit: 'ZSAT',
    purpose,
  };
}
