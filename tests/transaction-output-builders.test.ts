import { describe, expect, it } from 'vitest';
import { atomicZsat } from '../src/market/atomic-zsat';
import {
  createClaimTransactionOutput,
  createMintTransactionOutputs,
  createTransferTransactionOutput,
} from '../src/api/transaction-output-builders';

describe('transaction summary destination kinds', () => {
  it('marks configured mint destinations as addresses and missing destinations as labels', () => {
    const outputs = createMintTransactionOutputs({
      treasuryAddress: 'rzsat1qqqmintreceiverxmvw39',
      voucherWalletAddress: null,
      notConfiguredLabel: 'Not configured',
      mintCostSats: 25_000n,
      voucherFeeSats: 500n,
      mintPurpose: 'Mint payment',
      voucherPurpose: 'Voucher fee',
    });

    expect(outputs.map(({ destination, destinationKind, amount }) => [
      destination,
      destinationKind,
      amount,
    ])).toEqual([
      ['rzsat1qqqmintreceiverxmvw39', 'address', 25_000n],
      ['Not configured', 'label', 500n],
    ]);
  });

  it('marks the claim destination as a label', () => {
    expect(createClaimTransactionOutput('Your wallet', atomicZsat(1_000n), 'Claimed ZSAT'))
      .toMatchObject({ destination: 'Your wallet', destinationKind: 'label', amount: 1_000n });
  });

  it('marks a transfer recipient as an address', () => {
    expect(createTransferTransactionOutput('rzsat1qqqrecipientxmvw39', atomicZsat(250n), 'Transfer'))
      .toMatchObject({
        destination: 'rzsat1qqqrecipientxmvw39',
        destinationKind: 'address',
        amount: 250n,
      });
  });
});
