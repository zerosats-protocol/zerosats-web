import type { TransactionSummary } from '../api/types';
import type { TransferRelayQuote } from './node-transfer-relay';
import { createTransferTransactionOutput } from '../api/transaction-output-builders';
import { wholeZsatToAtomic } from '../market/atomic-zsat';

export function createNodeTransferSummary(input: {
  recipient: string;
  amountZsat: bigint;
  networkFeeSats: bigint | null;
  privacyMode: 'full' | 'semi';
  voucherDebit: bigint;
  purpose: string;
  relay?: TransferRelayQuote;
  availableVouchers?: bigint;
}): TransactionSummary {
  const amountAtomic = wholeZsatToAtomic(input.amountZsat);
  return {
    kind: 'transfer',
    outputs: [createTransferTransactionOutput(input.recipient, amountAtomic, input.purpose)],
    networkFeeSats: input.networkFeeSats,
    burnSats: 0n,
    networkFeePayer: input.privacyMode === 'full' ? 'node' : 'wallet',
    voucherDebitCount: input.privacyMode === 'full'
      ? input.relay ? BigInt(input.relay.quote.requiredVouchers) : input.voucherDebit : 0n,
    transferRecipient: input.recipient,
    transferAmountAtomic: amountAtomic,
    transferPrivacyMode: input.privacyMode,
    transferVoucherDebit: input.privacyMode === 'full'
      ? input.relay ? BigInt(input.relay.quote.requiredVouchers) : input.voucherDebit : 0n,
    transferRelayQuote: input.relay?.quote,
    transferRelayNodeUrl: input.relay?.nodeUrl,
    transferRelayNodeChecked: input.relay?.relayNodeChecked,
    transferRelayExpiresAt: input.relay?.expiresAt,
    transferRelayCreditsNeeded: input.relay?.creditsNeeded,
    transferVoucherAvailable: input.relay ? input.availableVouchers : undefined,
  };
}

export function withNodeVoucherBuyCount(summary: TransactionSummary, count: number): TransactionSummary {
  if (summary.kind !== 'voucher-buy') throw new TypeError('voucher purchase summary required');
  return { ...summary, voucherBuyCount: count };
}
