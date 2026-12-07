import { describe, expect, it, vi } from 'vitest';
import { nodeParamsView } from './helpers/node-params-view';
import { NodeApiClient, NodeApiError } from '../src/api/node-client';
import { normalizeNodeUrl, parseDataSource, parseNodeUrls } from '../src/api/node-url';
import * as params from 'zerosats-validator/consensus/params';
import recordedStatus from './fixtures/node-api-regtest/status.json';

const validViews: Record<string, unknown> = {
  '/status': { network: 'regtest', height: 10, ruleVersion: 1, stateRoot: 'a'.repeat(64), market: null,
    protocol: recordedStatus.protocol, stats: recordedStatus.stats, syncStoppedAtHeight: null },
  '/params': nodeParamsView(),
  '/market/lots?limit=100': {
    height: 10,
    total: 1,
    offset: 0,
    lots: [{
      listingTxid: 'c'.repeat(64),
      lotIndex: 0,
      unitPriceSats: 2,
      priceSats: '20',
      valueAtomic: '10000000',
      status: 'open',
      nodePayoutScriptHex: null,
      assignedStakeTxid: null,
    }],
  },
  '/market/lots?limit=500': {
    height: 10,
    total: 1,
    offset: 0,
    lots: [{
      listingTxid: 'c'.repeat(64),
      lotIndex: 0,
      unitPriceSats: 2,
      priceSats: '20',
      valueAtomic: '10000000',
      status: 'open',
      nodePayoutScriptHex: null,
      assignedStakeTxid: null,
    }],
  },
  '/market/price': {
    height: 10,
    currentPrice: 2,
    resetHeight: null,
    nextEvaluationHeight: 11,
    timeoutPriceDropHeight: null,
    priceDownTicksRemaining: 0,
    nextPriceDownAllowedHeight: 10,
    openLotAtomicByPrice: { '2': '10000000' },
    burnBpsAtPrice: { '2': 0 },
    priceHistory: [],
    priceEvents: [],
  },
  '/mint/stage': {
    height: 10,
    mintSoldAtomic: '0',
    soldShares: 0,
    mintCloseHeight: null,
    currentStage: 1,
    soldInCurrentStage: 0,
    totalSold: 0,
    stages: params.CONSENSUS_MINT_ECONOMICS.stageUnitPricesSatsPerZsat.map((priceSatsPerZsat, index) => ({
      stage: index + 1,
      priceSatsPerZsat,
      priceSatsPerShare: priceSatsPerZsat * Number(params.ZSAT_PER_SHARE),
    })),
  },
  '/notes/scan?fromHeight=0&limit=144': {
    height: 10,
    fromHeight: 0,
    nextHeight: null,
    blocks: [{
      height: 10,
      hash: 'a'.repeat(64),
      stateRoot: 'b'.repeat(64),
      firstLeafIndex: 0,
      leafCount: 1,
      leaves: ['7'],
      noteRoot: '8',
      payloads: [{ txid: 'c'.repeat(64), txIndex: 0, payloadHex: '00' }],
    }],
  },
  '/merkle/path/1': {
    height: 10,
    commitment: '1',
    leafIndex: 0,
    pathElements: Array(32).fill('0'),
    pathIndices: Array(32).fill(0),
    root: '2',
  },
  '/nullifiers/1': { height: 10, nullifier: '1', spent: false },
  '/digests/10': {
    height: 10,
    localRoot: 'a'.repeat(64),
    digests: [{ stakeTxid: 'c'.repeat(64), stateRoot: 'a'.repeat(64), height: 10, runningVersion: 1,
      matchesLocalRoot: true }],
  },
  '/relay/tx': { txid: 'b'.repeat(64) },
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

// The same timeout and retry schedule before and after the node's first answer.
function schedule(timeoutMs: number, retryDelaysMs: number[]) {
  return { timeoutMs, retryDelaysMs, firstContact: { timeoutMs, retryDelaysMs } };
}

describe('NodeApiClient', () => {
  it('rejects a BUY key index encoded as an unsafe JSON number', async () => {
    const block = { height: 1, hash: 'aa'.repeat(32), stateRoot: 'bb'.repeat(32), firstLeafIndex: 0,
      leafCount: 1, leaves: ['1'], noteRoot: '1', payloads: [], newCommitments: [{ leafIndex: 0,
        commitment: '1', txid: 'cc'.repeat(32), type: 'BUY', sourceData: {
          listingTxid: 'dd'.repeat(32), lotIndex: 0, buyerPk: '2', buyerKeyIndex: '6325168098907922289',
          valueAtomic: '1000000000000',
        } }], nullifiers: [], refunds: [], mints: [], claims: [] };
    const body = JSON.stringify({ height: 1, fromHeight: 0, nextHeight: null, blocks: [block] });
    const numericIndexBody = body.replace('"6325168098907922289"', '6325168098907922289');
    const client = new NodeApiClient('http://node.test', {
      fetcher: async () => new Response(numericIndexBody), retryDelaysMs: [],
    });
    await expect(client.notesScan()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('gives an unanswered node 6 s and one retry, then the steady schedule once it answers', async () => {
    vi.useFakeTimers();
    try {
      const hanging = (_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
      const unreachable = vi.fn(hanging);
      const client = new NodeApiClient('http://node.test', { fetcher: unreachable });
      const firstContact = expect(client.status()).rejects.toMatchObject({ code: 'TIMEOUT' });
      // 6 s, 0.5 s pause, 6 s: reported unreachable after 12.5 s.
      await vi.advanceTimersByTimeAsync(12_499);
      expect(unreachable).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      await firstContact;
      expect(client.isOffline).toBe(true);

      const steady = vi.fn()
        .mockResolvedValueOnce(jsonResponse(recordedStatus))
        .mockImplementation(hanging);
      const answered = new NodeApiClient('http://node.test', { fetcher: steady });
      await answered.status();
      const later = expect(answered.status()).rejects.toMatchObject({ code: 'TIMEOUT' });
      // After an answer: 8 s timeouts with 0.2 s and 0.5 s pauses, three attempts.
      await vi.advanceTimersByTimeAsync(24_699);
      expect(steady).toHaveBeenCalledTimes(4);
      await vi.advanceTimersByTimeAsync(1);
      await later;
    } finally {
      vi.useRealTimers();
    }
  });

  it('calls the global fetch as a browser allows it, not as a method of the client', async () => {
    // A browser's fetch refuses any receiver other than the window ("Illegal invocation").
    const browserFetch = vi.fn(function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      return Promise.resolve(new Response(JSON.stringify(recordedStatus)));
    });
    vi.stubGlobal('fetch', browserFetch);
    try {
      await expect(new NodeApiClient('http://127.0.0.1:4100').status()).resolves.toMatchObject({
        height: recordedStatus.height,
      });
      expect(browserFetch).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });


  it('validates configured data-source modes and node URLs without fallback', () => {
    expect(parseDataSource(undefined)).toBe('mock');
    expect(parseDataSource('nodes')).toBe('nodes');
    expect(() => parseDataSource('other')).toThrow('VITE_ZSAT_DATA_SOURCE must be mock or nodes');
    expect(() => parseNodeUrls('', 'nodes')).toThrow('VITE_ZSAT_NODE_URLS must include at least one node URL');
    expect(parseNodeUrls('https://node.example/path', 'nodes')).toEqual(['https://node.example']);
    expect(() => normalizeNodeUrl('https://user:secret@node.example')).toThrow(TypeError);
  });

  it('reads and validates every endpoint shape', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const key = url.pathname === '/relay/tx' ? '/relay/tx' : `${url.pathname}${url.search}`;
      return jsonResponse(validViews[key]);
    });
    const client = new NodeApiClient('http://node.test', { fetcher, retryDelaysMs: [] });
    expect((await client.status()).height).toBe(10);
    expect((await client.params()).ATOMIC_PER_ZSAT).toBe(params.ATOMIC_PER_ZSAT.toString());
    expect((await client.marketLots()).lots[0]?.valueAtomic).toBe('10000000');
    expect((await client.marketPrice())?.currentPrice).toBe(2);
    expect((await client.mintStage()).mintSoldAtomic).toBe('0');
    expect((await client.notesScan()).blocks[0]?.payloads).toHaveLength(1);
    expect((await client.merklePath('1')).commitment).toBe('1');
    expect((await client.nullifier('1')).spent).toBe(false);
    expect((await client.digests(10)).height).toBe(10);
    expect((await client.relayTransaction('00')).txid).toBe('b'.repeat(64));
    expect(fetcher).toHaveBeenCalledTimes(10);
  });

  it('accepts the node market response with numeric unit prices and both concrete lots', async () => {
    const listingTxid = 'bf6557d7693701bb2c6d351d91126deda27bdcd1d6212e069c8e32b2b7d5fed7';
    const payoutScript = '512091e3f69bef9524b30e39565b5b31f36cf61cad425625c9f3ffd6ae79aaa1b5be';
    const client = new NodeApiClient('http://node.test', {
      fetcher: async () => jsonResponse({
        height: 15273,
        total: 2,
        offset: 0,
        lots: [0, 1].map((lotIndex) => ({
          listingTxid,
          lotIndex,
          unitPriceSats: 10,
          priceSats: '100000',
          valueAtomic: '1000000000000',
          status: 'open',
          nodePayoutScriptHex: payoutScript,
          assignedStakeTxid: 'a'.repeat(64),
        })),
      }),
      retryDelaysMs: [],
    });

    const result = await client.marketLots({ limit: 20 });

    expect(result.height).toBe(15273);
    expect(result.lots.map((lot) => [lot.lotIndex, lot.unitPriceSats, lot.priceSats])).toEqual([
      [0, 10, '100000'],
      [1, 10, '100000'],
    ]);
    expect(result.lots.every((lot) => lot.status === 'open' && lot.nodePayoutScriptHex === payoutScript)).toBe(true);
    expect(result.lots.map((lot) => lot.assignedStakeTxid)).toEqual(['a'.repeat(64), 'a'.repeat(64)]);
  });

  it('requires assignedStakeTxid to be a 64-hex txid or null on every market lot', async () => {
    const lot = {
      listingTxid: 'b'.repeat(64), lotIndex: 0, unitPriceSats: 10, priceSats: '100000',
      valueAtomic: '1000000000000', status: 'open', nodePayoutScriptHex: null, newUnusedField: 7,
    };
    const read = async (extra: Record<string, unknown>) => await new NodeApiClient('http://node.test', {
      fetcher: async () => jsonResponse({ height: 1, total: 1, offset: 0, lots: [{ ...lot, ...extra }] }),
      retryDelaysMs: [],
    }).marketLots();

    expect((await read({ assignedStakeTxid: null })).lots[0].assignedStakeTxid).toBeNull();
    await expect(read({})).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(read({ assignedStakeTxid: 'AB' })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('rejects malformed views and noncanonical field elements with explicit codes', async () => {
    const malformed = new NodeApiClient('http://node.test', {
      fetcher: async () => jsonResponse({ height: 'bad' }), retryDelaysMs: [],
    });
    await expect(malformed.status()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(malformed.merklePath('01')).rejects.toMatchObject({ code: 'INVALID_PARAMETER' });
    expect(() => new NodeApiClient('http://user:secret@node.test')).toThrowError(NodeApiError);
  });

  it('rejects malformed response shapes at every endpoint', async () => {
    const malformedBodies: Array<[string, (client: NodeApiClient) => Promise<unknown>]> = [
      ['/status', (client) => client.status()],
      ['/params', (client) => client.params()],
      ['/market/lots?limit=100', (client) => client.marketLots()],
      ['/market/price', (client) => client.marketPrice()],
      ['/mint/stage', (client) => client.mintStage()],
      ['/notes/scan?fromHeight=0&limit=144', (client) => client.notesScan()],
      ['/merkle/path/1', (client) => client.merklePath('1')],
      ['/nullifiers/1', (client) => client.nullifier('1')],
      ['/digests/10', (client) => client.digests(10)],
      ['/relay/tx', (client) => client.relayTransaction('00')],
    ];
    for (const [expectedPath, invoke] of malformedBodies) {
      const client = new NodeApiClient('http://node.test', {
        fetcher: async (input) => {
          const url = new URL(String(input));
          const path = url.pathname === '/relay/tx' ? '/relay/tx' : `${url.pathname}${url.search}`;
          expect(path).toBe(expectedPath);
          return jsonResponse(expectedPath === '/params' ? [] : { malformed: true });
        },
        retryDelaysMs: [],
      });
      await expect(invoke(client)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    }
  });

  it('does not retry a successful response that fails shape validation', async () => {
    const fetcher = vi.fn(async () => jsonResponse({ malformed: true }));
    const client = new NodeApiClient('http://node.test', { fetcher, retryDelaysMs: [10, 20] });
    await expect(client.status()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('enforces the documented lot and note scan limits before fetching', async () => {
    const fetcher = vi.fn(async () => jsonResponse(validViews['/market/lots?limit=100']));
    const client = new NodeApiClient('http://node.test', { fetcher, retryDelaysMs: [] });
    expect((await client.marketLots({ limit: 500 })).lots).toHaveLength(1);
    await expect(client.marketLots({ limit: 501 })).rejects.toMatchObject({ code: 'INVALID_PARAMETER' });
    await expect(client.notesScan(0, 145)).rejects.toMatchObject({ code: 'INVALID_PARAMETER' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('rejects response arrays above the documented page limits', async () => {
    const oversized = new NodeApiClient('http://node.test', {
      fetcher: async (input) => {
        const path = new URL(String(input)).pathname;
        if (path === '/market/lots') return jsonResponse({ height: 10, total: 501, offset: 0, lots: Array(501).fill({}) });
        if (path === '/notes/scan') return jsonResponse({ height: 10, fromHeight: 0, nextHeight: null, blocks: Array(145).fill({}) });
        return jsonResponse({ height: 10, localRoot: null, digests: Array(501).fill({}) });
      },
      retryDelaysMs: [],
    });
    await expect(oversized.marketLots({ limit: 500 })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(oversized.notesScan(0, 144)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(oversized.digests(10)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('maps node error responses to typed errors and does not retry 4xx', async () => {
    const fetcher = vi.fn(async () => jsonResponse({ error: { code: 'INVALID_PARAMETER', message: 'bad limit' } }, 400));
    const client = new NodeApiClient('http://node.test', { fetcher, retryDelaysMs: [1, 2] });
    const response = client.status();
    await expect(response).rejects.toBeInstanceOf(NodeApiError);
    await expect(response).rejects.toMatchObject({ code: 'INVALID_PARAMETER', status: 400 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('times out, reports offline after network failure, and retries 5xx with backoff', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn()
      .mockRejectedValueOnce(new TypeError('network'))
      .mockResolvedValueOnce(jsonResponse(validViews['/status']));
    const client = new NodeApiClient('http://node.test', { fetcher, ...schedule(8_000, [25]) });
    const pending = client.status();
    await vi.advanceTimersByTimeAsync(25);
    expect((await pending).height).toBe(10);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const timeoutFetcher = vi.fn()
      .mockImplementationOnce((_input: RequestInfo | URL, init?: RequestInit) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      }))
      .mockResolvedValueOnce(jsonResponse(validViews['/status']));
    const timed = new NodeApiClient('http://node.test', { fetcher: timeoutFetcher, ...schedule(5, [10]) });
    const timeout = timed.status();
    const timeoutAssertion = expect(timeout).resolves.toMatchObject({ height: 10 });
    await vi.advanceTimersByTimeAsync(5);
    await vi.advanceTimersByTimeAsync(10);
    await timeoutAssertion;
    expect(timeoutFetcher).toHaveBeenCalledTimes(2);
    expect(timed.isOffline).toBe(false);
    const exhaustedTimeoutFetcher = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      }));
    const exhaustedTimeout = new NodeApiClient('http://timeout.test', {
      fetcher: exhaustedTimeoutFetcher,
      ...schedule(5, [10]),
    });
    const exhaustedRequest = exhaustedTimeout.status();
    const exhaustedAssertion = expect(exhaustedRequest).rejects.toMatchObject({ code: 'TIMEOUT' });
    await vi.advanceTimersByTimeAsync(20);
    await exhaustedAssertion;
    expect(exhaustedTimeoutFetcher).toHaveBeenCalledTimes(2);
    expect(exhaustedTimeout.isOffline).toBe(true);
    vi.useRealTimers();
  });

  it('retries a 5xx after the configured delay and reports offline when network retries end', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ error: { code: 'INTERNAL_ERROR', message: 'failed' } }, 500))
      .mockResolvedValueOnce(jsonResponse(validViews['/status']));
    const client = new NodeApiClient('http://node.test', { fetcher, ...schedule(8_000, [30]) });
    const response = client.status();
    await vi.advanceTimersByTimeAsync(30);
    expect((await response).height).toBe(10);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const offline = new NodeApiClient('http://offline.test', {
      fetcher: async () => { throw new TypeError('network'); },
      ...schedule(8_000, [10, 20]),
    });
    const offlineResponse = offline.status();
    const offlineAssertion = expect(offlineResponse).rejects.toMatchObject({ code: 'OFFLINE' });
    await vi.advanceTimersByTimeAsync(30);
    await offlineAssertion;
    expect(offline.isOffline).toBe(true);
    vi.useRealTimers();
  });

});
