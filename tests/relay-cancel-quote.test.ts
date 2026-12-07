import { describe, expect, it, vi } from 'vitest';
import { cancelUnusedRelayQuote } from '../src/api/relay-cancel-quote';

describe('unused relay quote cancellation', () => {
  it('confirms cancellation before a replacement quote can be requested', async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), method: String(init?.method), body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ cancelled: true }), { status: 200 });
    }) as typeof fetch;
    await cancelUnusedRelayQuote({
      nodeUrl: 'https://node.example/', network: 'signet', quoteId: 'quote-42', fetchImpl,
    });
    expect(calls).toEqual([{ url: 'https://node.example/relay/cancel', method: 'POST',
      body: { quoteId: 'quote-42' } }]);
  });

  it('stops retrying when the node refuses to release a reservation', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      error: { code: 'QUOTE_IN_PROGRESS' },
    }), { status: 409 })) as typeof fetch;
    await expect(cancelUnusedRelayQuote({
      nodeUrl: 'https://node.example/', network: 'signet', quoteId: 'quote-42', fetchImpl,
    })).rejects.toMatchObject({ code: 'QUOTE_IN_PROGRESS' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('requires HTTPS on signet and an explicit successful response', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ cancelled: false }))) as typeof fetch;
    await expect(cancelUnusedRelayQuote({
      nodeUrl: 'http://node.example/', network: 'signet', quoteId: 'quote-42', fetchImpl,
    })).rejects.toMatchObject({ code: 'RELAY_RESPONSE_INVALID' });
    expect(fetchImpl).toHaveBeenCalledTimes(0);
    await expect(cancelUnusedRelayQuote({
      nodeUrl: 'https://node.example/', network: 'signet', quoteId: 'quote-42', fetchImpl,
    })).rejects.toMatchObject({ code: 'RELAY_RESPONSE_INVALID' });
  });

  it('rejects a cancellation response above the wire byte limit', async () => {
    const fetchImpl = vi.fn(async () => new Response(' '.repeat(2049))) as typeof fetch;
    await expect(cancelUnusedRelayQuote({
      nodeUrl: 'https://node.example/', network: 'signet', quoteId: 'quote-42', fetchImpl,
    })).rejects.toMatchObject({ code: 'RELAY_RESPONSE_INVALID' });
  });
});
