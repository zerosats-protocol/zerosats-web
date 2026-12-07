import { describe, expect, it, vi } from 'vitest';
import { requestRelayQuote, submitRelayedTransaction } from 'zerosats-validator/wallet-browser';
import { buildRelayTransferDraft } from '../src/wallet/relay-transfer-draft';
import {
  relayQuoteExpired,
  relayQuoteRemainingSeconds,
  relayVoucherShortfall,
  canRefreshQuoteAutomatically,
  maxRelayQuoteFeeRate,
  validateTransferRelayQuote,
} from '../src/wallet/relay-quote-state';
import { getWalletErrorMessageKey } from '../src/wallet/error-message-key';
import { isPrivacyPaymentModeAvailable, selectPrivacyPaymentMode } from '../src/wallet/privacy-payment-mode';
import { refreshTransferRelayQuote } from '../src/wallet/refresh-transfer-quote';
import type { TransactionSummary } from '../src/api/types';
import { retryRelayReveal } from '../src/api/relay-retry-reveal';

const marker = { scriptHex: '51024e73', amountSats: '240' };
const quote = {
  quoteId: 'quote-42',
  operation: 'TRANSFER' as const,
  expiresAt: 120_000,
  // 3,000 vB at 3 sat/vB is 9,000 sats: three vouchers of 4,000 sats by the consensus formula.
  requiredVouchers: '3',
  totalVsize: 3_000,
  feeRateSatPerVb: '3',
  nodePayoutScriptHex: `5120${'44'.repeat(32)}`,
  nullifiers: ['123'],
  commit: { vsize: 1_000, feeSats: '3000', inputs: [] },
  reveal: { vsize: 2_000, feeSats: '6000', inputs: [], outputs: [marker] },
};

describe('full-private TRANSFER relay', () => {
  it('requests a real quote, passes it to the builder, and submits its relay draft', async () => {
    const requests: Array<{ url: string; body: unknown }> = [];
    const fakeFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify(url.endsWith('/relay/quote') ? quote : {
        commitTxid: 'aa'.repeat(32),
        revealTxid: 'bb'.repeat(32),
      }), { status: 200 });
    }) as typeof fetch;
    const receivedQuote = await requestRelayQuote({
      nodeUrl: 'https://node.example',
      operation: 'TRANSFER',
      outputs: [marker],
      nullifiers: ['123'],
      fetchImpl: fakeFetch,
    });
    const relayDraft = { quoteId: receivedQuote.quoteId, operation: 'TRANSFER', creditsSpent: '3' };
    const buildTransfer = vi.fn(async (_params: unknown) => ({ relayDraft }));
    const built = await buildRelayTransferDraft({ buildTransfer } as never, {
      relayQuote: receivedQuote,
      proofResult: { payloadHex: 'aabb', hbody: '1', outputs: [marker] },
      outputs: [marker],
      statusView: { config: { market: {} } },
      nowMs: 1_000,
    } as never);
    const submitted = await submitRelayedTransaction({
      nodeUrl: 'https://node.example',
      draft: built,
      fetchImpl: fakeFetch,
    });
    expect(receivedQuote.requiredVouchers).toBe('3');
    const passedParams = buildTransfer.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(passedParams.relayQuote).toBe(receivedQuote);
    expect('feeMode' in passedParams).toBe(false);
    // The node funds every BTC input; the validator refuses a relayed draft that carries wallet inputs.
    expect('fundingUtxos' in passedParams).toBe(false);
    expect('carrierFundingUtxo' in passedParams).toBe(false);
    expect(requests).toEqual([
      { url: 'https://node.example/relay/quote', body: {
        operation: 'TRANSFER', outputs: [marker], nullifiers: ['123'],
      } },
      { url: 'https://node.example/relay/submit', body: relayDraft },
    ]);
    expect(submitted).toEqual({ commitTxid: 'aa'.repeat(32), revealTxid: 'bb'.repeat(32) });
  });

  it('shows the quoted count and detects expiry at the exact millisecond boundary', () => {
    expect(() => validateTransferRelayQuote(quote, 2)).not.toThrow();
    expect(relayVoucherShortfall(quote.requiredVouchers, 2n)).toBe(1n);
    expect(relayVoucherShortfall(quote.requiredVouchers, 3n)).toBe(0n);
    expect(relayQuoteRemainingSeconds(quote.expiresAt, 119_001)).toBe(1);
    expect(relayQuoteExpired(quote.expiresAt, 119_999)).toBe(false);
    expect(relayQuoteExpired(quote.expiresAt, 120_000)).toBe(true);
    expect(() => validateTransferRelayQuote({ ...quote, nullifiers: [] }, 2))
      .toThrowError(expect.objectContaining({ code: 'RELAY_QUOTE_INVALID' }));
  });

  it('refreshes an expired quote automatically only once per transaction (M2)', () => {
    expect(canRefreshQuoteAutomatically(0)).toBe(true);
    expect(canRefreshQuoteAutomatically(1)).toBe(false);
  });

  it('bounds the quoted fee rate, size and voucher count (M1)', () => {
    const invalid = expect.objectContaining({ code: 'RELAY_QUOTE_INVALID' });
    // Local estimate 2 sat/vB: the cap is max(2 x 2, 2 + 5) = 7 sat/vB.
    expect(maxRelayQuoteFeeRate(2)).toBe(7);
    expect(maxRelayQuoteFeeRate(10)).toBe(20);
    expect(() => validateTransferRelayQuote({ ...quote, feeRateSatPerVb: '4', requiredVouchers: '3' }, 2))
      .not.toThrow();
    expect(() => validateTransferRelayQuote({ ...quote, feeRateSatPerVb: '8', requiredVouchers: '6' }, 2))
      .toThrowError(invalid);
    expect(() => validateTransferRelayQuote({ ...quote, totalVsize: 4_001 }, 2)).toThrowError(invalid);
    expect(() => validateTransferRelayQuote({ ...quote, requiredVouchers: '4' }, 2)).toThrowError(invalid);
    expect(() => validateTransferRelayQuote({ ...quote, requiredVouchers: '2' }, 2)).toThrowError(invalid);
  });

  it('re-quotes an expired transfer and requires the new voucher count', async () => {
    const summary = {
      kind: 'transfer',
      transferRecipient: 'recipient',
      transferAmountAtomic: 25n,
      transferPrivacyMode: 'full',
      transferRelayQuote: quote,
      voucherDebitCount: 3n,
      outputs: [],
      networkFeeSats: 0n,
      burnSats: 0n,
    } as TransactionSummary;
    expect(relayQuoteExpired(quote.expiresAt, 120_000)).toBe(true);
    const newQuote = { ...quote, quoteId: 'quote-43', requiredVouchers: '4', expiresAt: 240_000 };
    const prepare = vi.fn(async () => ({ quote: newQuote, nodeUrl: 'https://node.example', relayNodeChecked: false,
      expiresAt: 360_000 }));
    const refreshed = await refreshTransferRelayQuote(summary, 3n, prepare);
    expect(prepare).toHaveBeenCalledWith('recipient', 25n);
    expect(refreshed.transferRelayQuote?.quoteId).toBe('quote-43');
    expect(refreshed.voucherDebitCount).toBe(4n);
    expect(refreshed.transferRelayNodeChecked).toBe(false);
    expect(refreshed.transferRelayExpiresAt).toBe(360_000);
    expect(relayVoucherShortfall(refreshed.transferRelayQuote!.requiredVouchers,
      refreshed.transferVoucherAvailable!)).toBe(1n);
    expect(refreshed.transferPrivacyMode).toBe('full');
  });

  it.each([
    'RELAY_DISABLED', 'NODE_SYNCING', 'INSUFFICIENT_NODE_FUNDS', 'RELAY_ADVANCE_LIMIT',
    'QUOTE_LIMIT', 'RATE_LIMITED', 'RELAY_UNKNOWN',
  ])('keeps full privacy selected when the node returns %s', (code) => {
    expect(getWalletErrorMessageKey(code) ?? 'errors.relayUnknown').toMatch(/^errors\./);
    expect(selectPrivacyPaymentMode('full', true, 5n, 3n, 'TRANSFER', 'regtest')).toBe('full');
    expect(isPrivacyPaymentModeAvailable('TRANSFER', 'regtest', 'full')).toBe(true);
    expect(isPrivacyPaymentModeAvailable('LIST', 'regtest', 'full')).toBe(false);
  });

  it('retries reveal with only the quote ID and validates both transaction IDs', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fakeFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ commitTxid: 'cc'.repeat(32), revealTxid: 'dd'.repeat(32) }));
    }) as typeof fetch;
    expect(await retryRelayReveal({
      nodeUrl: 'https://node.example/', network: 'signet', quoteId: 'quote-42', fetchImpl: fakeFetch,
    })).toEqual({ commitTxid: 'cc'.repeat(32), revealTxid: 'dd'.repeat(32) });
    expect(calls).toEqual([{ url: 'https://node.example/relay/retry-reveal', body: { quoteId: 'quote-42' } }]);
    await expect(retryRelayReveal({
      nodeUrl: 'https://node.example/', network: 'signet', quoteId: 'quote-42',
      fetchImpl: (async () => new Response(JSON.stringify({ revealTxid: 'dd'.repeat(32) }))) as typeof fetch,
    })).rejects.toMatchObject({ code: 'RELAY_RESPONSE_INVALID' });
  });

  it('sends retry-reveal over HTTPS only, except to a regtest node on this machine (L2)', async () => {
    const ok = (async () => new Response(JSON.stringify({ commitTxid: 'cc'.repeat(32),
      revealTxid: 'dd'.repeat(32) }))) as typeof fetch;
    await expect(retryRelayReveal({ nodeUrl: 'http://node.example/', network: 'signet', quoteId: 'q', fetchImpl: ok }))
      .rejects.toMatchObject({ code: 'RELAY_RESPONSE_INVALID' });
    const local = 'http://127.0.0.1:4290/';
    await expect(retryRelayReveal({ nodeUrl: local, network: 'signet', quoteId: 'q', fetchImpl: ok }))
      .rejects.toMatchObject({ code: 'RELAY_RESPONSE_INVALID' });
    await expect(retryRelayReveal({ nodeUrl: local, network: 'regtest', quoteId: 'q', fetchImpl: ok }))
      .resolves.toEqual({ commitTxid: 'cc'.repeat(32), revealTxid: 'dd'.repeat(32) });
  });
});
