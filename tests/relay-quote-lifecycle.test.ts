import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TransactionSummary } from '../src/api/types';
import { afterQuoteOrCancel, mayCloseWithoutRelease, releaseUnusedQuote } from '../src/wallet/relay-quote-lifecycle';

const quote = (expiresAt: number) => ({
  transferRelayNodeUrl: 'https://node.example/',
  transferRelayQuote: { quoteId: 'quote-1' },
  transferRelayExpiresAt: expiresAt,
}) as TransactionSummary;

afterEach(() => vi.restoreAllMocks());

describe('unused relay quote release', () => {
  it('cancels an active quote before the wallet changes its inputs', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ cancelled: true }), { status: 200 }));
    await releaseUnusedQuote(quote(Date.now() + 60_000));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://node.example/relay/cancel');
  });

  it('accepts an expired quote that the node already removed', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(
      JSON.stringify({ error: { code: 'QUOTE_NOT_CANCELLABLE' } }), { status: 409 }));
    await expect(releaseUnusedQuote(quote(Date.now() - 1))).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('does not ignore refusal for an active quote or a node outage', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      JSON.stringify({ error: { code: 'QUOTE_NOT_CANCELLABLE' } }), { status: 409 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'RELAY_DISABLED' } }), { status: 503 }));
    await expect(releaseUnusedQuote(quote(Date.now() + 60_000)))
      .rejects.toMatchObject({ code: 'QUOTE_NOT_CANCELLABLE' });
    await expect(releaseUnusedQuote(quote(Date.now() - 1)))
      .rejects.toMatchObject({ code: 'RELAY_DISABLED' });
  });

  it('accepts a live quote the node has just reported as expired and no longer holds', async () => {
    // The node expires quotes by block height too; this page's clock still calls the quote live (review F3).
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(
      JSON.stringify({ error: { code: 'QUOTE_NOT_CANCELLABLE' } }), { status: 422 }));
    await expect(releaseUnusedQuote(quote(Date.now() + 60_000), true)).resolves.toBeUndefined();
  });

  it('still reports a node outage for a quote the node reported as expired', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(
      JSON.stringify({ error: { code: 'RELAY_DISABLED' } }), { status: 503 }));
    await expect(releaseUnusedQuote(quote(Date.now() + 60_000), true))
      .rejects.toMatchObject({ code: 'RELAY_DISABLED' });
  });

  it('reports a node that cannot be reached as a failed cancellation', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(releaseUnusedQuote(quote(Date.now() + 60_000)))
      .rejects.toMatchObject({ code: 'RELAY_CANCEL_FAILED' });
  });

  it('lets the dialog close without a release only for an expired quote or a second cancel', () => {
    const now = 1_000_000;
    // Live quote, first failed cancel: the dialog stays and shows the failure.
    expect(mayCloseWithoutRelease(quote(now + 1), null, now)).toBe(false);
    // A failed cancel of another quote does not count for this one.
    expect(mayCloseWithoutRelease(quote(now + 1), 'quote-0', now)).toBe(false);
    // Second cancel of the same quote.
    expect(mayCloseWithoutRelease(quote(now + 1), 'quote-1', now)).toBe(true);
    // Expired: the node's own timer releases it.
    expect(mayCloseWithoutRelease(quote(now), null, now)).toBe(true);
  });

  it('releases a quote if validation after issuance fails', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ cancelled: true }), { status: 200 }));
    const failure = Object.assign(new Error('node status unavailable'), { code: 'NODE_UNAVAILABLE' });
    await expect(afterQuoteOrCancel('quote-1', 'https://node.example/', async () => {
      throw failure;
    })).rejects.toBe(failure);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://node.example/relay/cancel');
  });

  it('keeps a verified quote active', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    await expect(afterQuoteOrCancel('quote-1', 'https://node.example/', async () => 'verified'))
      .resolves.toBe('verified');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('retains the validation cause when cleanup also fails', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(
      JSON.stringify({ error: { code: 'RELAY_UNAVAILABLE' } }), { status: 503 }));
    const validationError = Object.assign(new Error('node status unavailable'), { code: 'NODE_UNAVAILABLE' });
    await expect(afterQuoteOrCancel('quote-1', 'https://node.example/', async () => {
      throw validationError;
    })).rejects.toMatchObject({ code: 'RELAY_UNAVAILABLE', cause: validationError });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
