import type { TransactionSummary } from '../api/types';
import { ACTIVE_NETWORK } from '../node/network';
import type { TransferRelayQuote } from './node-transfer-relay';
import { cancelRelayQuote } from './relay-quote-lifecycle';

export async function refreshTransferRelayQuote(
  summary: TransactionSummary,
  availableVouchers: bigint,
  prepare: (recipient: string, amountAtomic: bigint) => Promise<TransferRelayQuote>,
): Promise<TransactionSummary> {
  if (!summary.transferRecipient || summary.transferAmountAtomic === undefined) {
    throw Object.assign(new Error('transfer details are missing'), { code: 'RELAY_QUOTE_INVALID' });
  }
  const relay = await prepare(summary.transferRecipient, summary.transferAmountAtomic);
  return {
    ...summary,
    transferRelayQuote: relay.quote,
    transferRelayNodeUrl: relay.nodeUrl,
    transferRelayNodeChecked: relay.relayNodeChecked,
    transferRelayExpiresAt: relay.expiresAt,
    transferRelayCreditsNeeded: relay.creditsNeeded,
    transferVoucherDebit: BigInt(relay.quote.requiredVouchers),
    voucherDebitCount: BigInt(relay.quote.requiredVouchers),
    transferVoucherAvailable: availableVouchers,
  };
}

// A new relay quote for a full-privacy TRANSFER or voucher TRANSFER that waits for confirmation, as its summary. Loaded
// on first use (useTransactionFlow), so the first page load does not carry it (entry budget, 12-01).
export async function refreshRelayQuoteSummary(summary: TransactionSummary, availableVouchers: bigint):
  Promise<TransactionSummary> {
  if (summary.kind !== 'voucher-transfer') {
    const { prepareNodeFullTransferQuote } = await import('./node-transfer-relay');
    return refreshTransferRelayQuote(summary, availableVouchers, prepareNodeFullTransferQuote);
  }
  const { prepareNodeVoucherTransferQuote } = await import('./node-voucher-transfer');
  const relay = await prepareNodeVoucherTransferQuote(summary.voucherTransferRecipient!, summary.voucherTransferCount!);
  const debit = BigInt(relay.quote.requiredVouchers);
  if (summary.voucherTransferCount! + debit > availableVouchers) {
    await cancelRelayQuote({ nodeUrl: relay.nodeUrl, network: ACTIVE_NETWORK, quoteId: relay.quote.quoteId });
    throw Object.assign(new Error('insufficient vouchers after quote refresh'), {
      code: 'TRANSFER_VOUCHERS_INSUFFICIENT',
    });
  }
  return {
    ...summary,
    voucherDebitCount: debit,
    transferRelayQuote: relay.quote,
    transferRelayNodeUrl: relay.nodeUrl,
    transferRelayNodeChecked: relay.relayNodeChecked,
    transferRelayExpiresAt: relay.expiresAt,
    voucherTransferRelayCreditsNeeded: relay.creditsNeeded,
    transferVoucherAvailable: availableVouchers,
  };
}
