import { describe, expect, it, vi } from 'vitest';
import { ProofAssetProgress } from '../src/components/ProofAssetProgress';
import { createProofAssetLoader, PRODUCTION_PROOF_ASSETS } from '../src/wallet/proof-asset-loader';
import { getMessage, loadLocale } from '../src/i18n';

const fixtureBytes = new TextEncoder().encode('fixture wasm and zkey bytes');
const fixtureHash = 'eba58df7a649bbf320380f95477006269420c555ba0effc7f48aa64197827c0b';
const fixtureAssets = {
  'transfer2x2-referral': {
    wasm: { sha256: fixtureHash, expectedBytes: fixtureBytes.byteLength },
    zkey: { sha256: '0'.repeat(64), expectedBytes: 1 },
  },
};

function createMemoryCache() {
  const entries = new Map<string, Response>();
  const cache: Cache = {
    match: vi.fn(async (key: RequestInfo | URL) => entries.get(String(key))?.clone()),
    put: vi.fn(async (key: RequestInfo | URL, response: Response) => {
      entries.set(String(key), response.clone());
    }),
    delete: vi.fn(async (key: RequestInfo | URL) => entries.delete(String(key))),
    add: vi.fn(async () => undefined),
    addAll: vi.fn(async () => undefined),
    keys: vi.fn(async () => []),
    matchAll: vi.fn(async () => []),
  };
  return { cache, entries };
}

function createCacheStorage(cache: Cache): CacheStorage {
  return {
    open: vi.fn(async () => cache),
    has: vi.fn(async () => true),
    delete: vi.fn(async () => true),
    keys: vi.fn(async () => ["zerosats-proof-assets-v1"]),
    match: vi.fn(async () => undefined),
  };
}

describe('proof asset loader', () => {
  it('fetches, verifies, and stores an asset on first use', async () => {
    const { cache } = createMemoryCache();
    const fetcher = vi.fn(async () => new Response(fixtureBytes));
    const load = createProofAssetLoader({
      expectedAssets: fixtureAssets,
      fetcher,
      cacheStorage: createCacheStorage(cache),
    });

    const result = await load('transfer2x2-referral', 'wasm');

    expect(Array.from(result)).toEqual(Array.from(fixtureBytes));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(cache.put).mock.calls[0][0])).toContain(fixtureHash);
  });

  it('reports received bytes as download chunks arrive', async () => {
    const fetcher = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(fixtureBytes.slice(0, 5));
        controller.enqueue(fixtureBytes.slice(5));
        controller.close();
      },
    })));
    const progress: Array<{ receivedBytes: number; expectedBytes: number }> = [];
    const load = createProofAssetLoader({ expectedAssets: fixtureAssets, fetcher });

    await load('transfer2x2-referral', 'wasm', (update) => progress.push(update));

    expect(progress).toEqual([
      { circuit: 'transfer2x2-referral', file: 'wasm', receivedBytes: 5, expectedBytes: 27 },
      { circuit: 'transfer2x2-referral', file: 'wasm', receivedBytes: 27, expectedBytes: 27 },
    ]);
  });

  it('reads a verified cached asset without fetching again', async () => {
    const { cache } = createMemoryCache();
    const fetcher = vi.fn(async () => new Response(fixtureBytes));
    const load = createProofAssetLoader({
      expectedAssets: fixtureAssets,
      fetcher,
      cacheStorage: createCacheStorage(cache),
    });

    await load('transfer2x2-referral', 'wasm');
    const result = await load('transfer2x2-referral', 'wasm');

    expect(Array.from(result)).toEqual(Array.from(fixtureBytes));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('deletes a tampered cache entry, refetches, and verifies the replacement', async () => {
    const { cache, entries } = createMemoryCache();
    const fetcher = vi.fn(async () => new Response(fixtureBytes));
    const load = createProofAssetLoader({
      expectedAssets: fixtureAssets,
      fetcher,
      cacheStorage: createCacheStorage(cache),
    });
    const cacheKey = `/proof-assets/transfer2x2-referral.wasm?sha256=${fixtureHash}`;
    entries.set(cacheKey, new Response('tampered cache data'));

    const result = await load('transfer2x2-referral', 'wasm');

    expect(Array.from(result)).toEqual(Array.from(fixtureBytes));
    expect(cache.delete).toHaveBeenCalledWith(cacheKey);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('keeps the wasm and the zkey of one circuit as separate verified files', async () => {
    const fetcher = vi.fn(async (_url: RequestInfo | URL) => new Response(fixtureBytes));
    const load = createProofAssetLoader({ expectedAssets: fixtureAssets, fetcher });

    await expect(load('transfer2x2-referral', 'zkey')).rejects.toThrow('PROOF_ASSET_HASH_MISMATCH');
    expect(String(fetcher.mock.calls[0][0])).toBe(`/proof-assets/transfer2x2-referral.zkey?sha256=${'0'.repeat(64)}`);
  });

  it('rejects a tampered download with a clear error code', async () => {
    const fetcher = vi.fn(async () => new Response('tampered download'));
    const load = createProofAssetLoader({ expectedAssets: fixtureAssets, fetcher });

    await expect(load('transfer2x2-referral', 'wasm')).rejects.toThrow(
      'PROOF_ASSET_HASH_MISMATCH: Downloaded asset failed SHA-256 verification.',
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('rejects bytes that do not match the validator-pinned hold zkey', async () => {
    const fetcher = vi.fn(async () => new Response(fixtureBytes));
    const load = createProofAssetLoader({ expectedAssets: PRODUCTION_PROOF_ASSETS, fetcher });

    await expect(load('hold', 'zkey')).rejects.toThrow(
      'PROOF_ASSET_HASH_MISMATCH: Downloaded asset failed SHA-256 verification.',
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('loads and verifies in memory when Cache Storage is unavailable', async () => {
    const fetcher = vi.fn(async () => new Response(fixtureBytes));
    const load = createProofAssetLoader({
      expectedAssets: fixtureAssets,
      fetcher,
      cacheStorage: { open: vi.fn(async () => { throw new Error('storage blocked'); }) } as unknown as CacheStorage,
    });

    const result = await load('transfer2x2-referral', 'wasm');

    expect(Array.from(result)).toEqual(Array.from(fixtureBytes));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('proof asset progress copy', () => {
  const translatorFor = (locale: 'en' | 'zh-CN') => (key: string, values: Record<string, string | number> = {}) =>
    Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
      getMessage(locale, key));

  it('shows received and expected bytes in English', () => {
    const output = ProofAssetProgress({
      circuitLabel: 'transfer',
      receivedBytes: 4800,
      expectedBytes: 15000,
      locale: 'en',
      t: translatorFor('en'),
    });
    const children = output.props.children as Array<{ props: { children?: string; value?: number } }>;

    expect(children[0].props.children).toBe('Loading transfer proof files: 4,800 / 15,000 bytes');
    expect(children[1].props.value).toBe(32);
  });

  it('shows received and expected bytes in Simplified Chinese', async () => {
    await loadLocale('zh-CN');
    const output = ProofAssetProgress({
      circuitLabel: '转账',
      receivedBytes: 4800,
      expectedBytes: 15000,
      locale: 'zh-CN',
      t: translatorFor('zh-CN'),
    });
    const children = output.props.children as Array<{ props: { children?: string; value?: number } }>;

    expect(children[0].props.children).toBe('正在加载 转账 证明文件：4,800 / 15,000 字节');
    expect(children[1].props.value).toBe(32);
  });
});
