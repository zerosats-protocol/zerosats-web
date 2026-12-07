import { VOUCHER_PRICE_SATS } from 'zerosats-validator/consensus/params';
import type { TransactionSummary } from '../api/types';
import { sumOutputAmount } from '../api/summary-totals';
import type { NetworkStage } from '../node/snapshot-types';

export const MIN_VOUCHER_BUY_COUNT = 1;
export const MAX_VOUCHER_BUY_COUNT = 100;
export const DEFAULT_VOUCHER_BUY_COUNT = 5;

export function getVoucherBuyCount(summary: TransactionSummary): bigint {
  return sumOutputAmount(summary, 'vouchers');
}

export function isValidVoucherBuySummary(summary: TransactionSummary, stage: NetworkStage): boolean {
  const voucherCount = getVoucherBuyCount(summary);
  const paymentSats = sumOutputAmount(summary, 'sats');
  return summary.kind === 'voucher-buy'
    && summary.networkFeeSats !== null
    && summary.networkFeeSats >= 0n
    && summary.burnSats === 0n
    && stage !== 'mint'
    && voucherCount >= 1n
    && voucherCount <= BigInt(MAX_VOUCHER_BUY_COUNT)
    && paymentSats === voucherCount * VOUCHER_PRICE_SATS
    && summary.outputs.length === 2
    && summary.outputs.every((output) => output.destination === 'protocol-voucher-wallet');
}

export function createVoucherBuySummary(
  count: number,
  networkFeeSats: bigint | null,
  destinationLabel: string,
  paymentPurpose: string,
  voucherPurpose: string,
): TransactionSummary | null {
  if (!Number.isSafeInteger(count)
    || count < MIN_VOUCHER_BUY_COUNT
    || count > MAX_VOUCHER_BUY_COUNT
    || networkFeeSats === null
    || networkFeeSats < 0n) return null;

  const voucherCount = BigInt(count);
  const paymentSats = voucherCount * VOUCHER_PRICE_SATS;
  return {
    kind: 'voucher-buy',
    outputs: [
      {
        destination: 'protocol-voucher-wallet',
        destinationKind: 'label',
        displayDestination: destinationLabel,
        amount: paymentSats,
        unit: 'sats',
        purpose: paymentPurpose,
      },
      {
        destination: 'protocol-voucher-wallet',
        destinationKind: 'label',
        displayDestination: destinationLabel,
        amount: voucherCount,
        unit: 'vouchers',
        purpose: voucherPurpose,
      },
    ],
    networkFeeSats,
    burnSats: 0n,
  };
}
