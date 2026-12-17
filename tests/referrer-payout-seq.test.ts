import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { confirmReferrerPayoutSeq } from '../src/wallet/referrer-payout-seq';
import { loadWalletBrowser } from '../src/wallet/wallet-browser-loader';

const OWNER = '1234567890123456789';
const ROOT = 'ab'.repeat(32);

function endpoint(apiUrl: string) {
  return { stakeId: `stake-${apiUrl}`, apiUrl, lastDigestHeight: 10 };
}

// A node's /status-view sends referrers as the [ownerId, record] pairs of its Map (createStatusViewRaw).
function statusView(payoutSeq: string, stateRoot = ROOT) {
  return {
    height: 120,
    stateRoot,
    referrers: [
      ['999', { payoutSeq: '7', payoutScriptHex: `5120${'22'.repeat(32)}` }],
      [OWNER, { payoutSeq, payoutScriptHex: `5120${'11'.repeat(32)}` }],
    ],
  };
}

describe('referrer payoutSeq confirmed by nodes', () => {
  // Warm the validator's lazy browser entry before tests start their default 5 s test timeout.
  // The network is named as main.tsx does at startup.
  beforeAll(async () => (await loadWalletBrowser()).setWalletNetwork('regtest'), 30_000);

  afterEach(() => vi.unstubAllGlobals());

  it('reads whole /status-view snapshots and never sends the referrer to a node', async () => {
    const requests: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal('fetch', vi.fn(function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
      // A browser refuses any receiver other than the window.
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      requests.push({ url: String(input), init });
      return Promise.resolve(new Response(JSON.stringify(statusView('2'))));
    }));
    const confirmed = await confirmReferrerPayoutSeq(
      [endpoint('http://127.0.0.1:4100'), endpoint('http://127.0.0.1:4101')],
      OWNER,
    );
    expect(confirmed).toEqual({ payoutSeq: '2', height: 120, stateRoot: ROOT, agreedNodes: 2, askedNodes: 2,
      comparedNodes: 2, tradeable: true });
    expect(requests.map((request) => request.url).sort())
      .toEqual(['http://127.0.0.1:4100/status-view', 'http://127.0.0.1:4101/status-view']);
    for (const request of requests) {
      expect(request.init?.method).toBe('GET');
      expect(request.init?.body).toBeUndefined();
      expect(request.url).not.toContain(OWNER);
    }
  });

  it('reports a single checking node through agreedNodes, with the registered referrer\'s payoutSeq', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(statusView('1')))));
    const confirmed = await confirmReferrerPayoutSeq([endpoint('http://127.0.0.1:4100')], OWNER);
    expect(confirmed.agreedNodes).toBe(1);
    expect(confirmed.payoutSeq).toBe('1');
  });

  it('builds nothing on a payoutSeq only one of several asked nodes could vouch for', async () => {
    const upgraded = { upgrade: { status: 'CURRENT', quietPeriod: false } };
    // The second node is OUTDATED: it refuses /status-view, so only the first could be compared (validator a4fdc41c5).
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (String(input).includes(':4101')
      ? new Response(JSON.stringify({ error: { code: 'NODE_OUTDATED', message: 'upgrade' } }), { status: 503 })
      : new Response(JSON.stringify({ ...statusView('2'), ...upgraded })))));
    await expect(confirmReferrerPayoutSeq([endpoint('http://127.0.0.1:4100'), endpoint('http://127.0.0.1:4101')],
      OWNER)).rejects.toMatchObject({ code: 'REFERRER_PAYOUT_SEQ_UNCONFIRMED' });
  });

  it('reads 0 for an owner that has not registered yet', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(statusView('3')))));
    const confirmed = await confirmReferrerPayoutSeq([endpoint('http://127.0.0.1:4100')], '424242');
    expect(confirmed.payoutSeq).toBe('0');
  });

  it('refuses a node whose referrers are not the [owner, record] list', async () => {
    const malformed = { height: 120, stateRoot: ROOT, referrers: { [OWNER]: { payoutSeq: '1' } } };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(malformed))));
    await expect(confirmReferrerPayoutSeq([endpoint('http://127.0.0.1:4100')], OWNER))
      .rejects.toMatchObject({ code: 'NODE_STATUS_MALFORMED' });
  });

  it('gives node disagreements an error code the wallet copy is keyed by', async () => {
    const differentSeq = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(statusView('1'))))
      .mockResolvedValueOnce(new Response(JSON.stringify(statusView('2'))));
    vi.stubGlobal('fetch', differentSeq);
    await expect(confirmReferrerPayoutSeq([endpoint('http://a.test'), endpoint('http://b.test')], OWNER))
      .rejects.toMatchObject({ code: 'REFERRER_PAYOUT_SEQ_MISMATCH' });

    const differentRoot = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(statusView('1'))))
      .mockResolvedValueOnce(new Response(JSON.stringify(statusView('1', 'cd'.repeat(32)))));
    vi.stubGlobal('fetch', differentRoot);
    await expect(confirmReferrerPayoutSeq([endpoint('http://a.test'), endpoint('http://b.test')], OWNER))
      .rejects.toMatchObject({ code: 'NODE_STATE_ROOT_MISMATCH' });
  });
});
