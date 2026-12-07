import { afterEach, describe, expect, it, vi } from 'vitest';
import { regtestApiUrl, regtestRequest } from '../src/wallet/regtest-client';

function connectionReset() {
  return Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
}

describe('regtest client connection resets', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends a GET again once when the reused connection was reset', async () => {
    const fetcher = vi.fn()
      .mockRejectedValueOnce(connectionReset())
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: 'http://127.0.0.1:4100' })));
    vi.stubGlobal('location', new URL('http://127.0.0.1:5173/'));
    vi.stubGlobal('fetch', fetcher);
    await expect(regtestRequest<{ url: string }>('node')).resolves.toEqual({ url: 'http://127.0.0.1:4100' });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][0]).toBe('http://127.0.0.1:5173/api/regtest/node');
  });

  it('never sends a POST twice, since the server may have applied it', async () => {
    const fetcher = vi.fn().mockRejectedValue(connectionReset());
    vi.stubGlobal('location', new URL('http://127.0.0.1:5173/'));
    vi.stubGlobal('fetch', fetcher);
    await expect(regtestRequest('mine', { blocks: 1 })).rejects.toThrow('fetch failed');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not retry other network errors', async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    vi.stubGlobal('location', new URL('http://127.0.0.1:5173/'));
    vi.stubGlobal('fetch', fetcher);
    await expect(regtestRequest('status')).rejects.toThrow('fetch failed');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('regtest client outside development', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  // A production build has no /api/regtest route; the bundler drops the request code, and nothing is sent.
  it('sends no request and builds no route', async () => {
    const fetcher = vi.fn();
    vi.stubEnv('DEV', false);
    vi.stubGlobal('location', new URL('http://127.0.0.1:5173/'));
    vi.stubGlobal('fetch', fetcher);
    await expect(regtestRequest('status')).rejects.toThrow('only on the development server');
    expect(() => regtestApiUrl('connect')).toThrow('only on the development server');
    expect(fetcher).not.toHaveBeenCalled();
  });
});
