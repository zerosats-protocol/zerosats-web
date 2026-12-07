import { afterEach, describe, expect, it, vi } from 'vitest';

const submitAnchorPresigns = vi.fn();
vi.mock('../src/wallet/wallet-browser-loader', () => ({ loadWalletBrowser: async () => ({ submitAnchorPresigns }) }));

const { submitPresignsWithRetry } = await import('../src/wallet/anchor-presigns');
const listing = { revealTxid: 'ab'.repeat(32), presigns: [{ lotIndex: 0, psbt: 'cHNidP8=' }] };

describe('anchor presignature delivery', () => {
  it('retries a full node store with backoff and reports busy while it waits', async () => {
    submitAnchorPresigns.mockReset()
      .mockResolvedValueOnce([
        { nodeUrl: 'https://a', lotIndex: 0, stored: true },
        { nodeUrl: 'https://b', lotIndex: 0, error: 'PRESIGN_STORE_FULL' },
      ])
      .mockResolvedValueOnce([{ nodeUrl: 'https://b', lotIndex: 0, stored: true }]);
    const busy: boolean[] = [];
    const waits: number[] = [];
    const results = await submitPresignsWithRetry({
      nodeUrls: ['https://a', 'https://b'],
      listing,
      onBusy: (state) => busy.push(state),
      wait: async (ms) => { waits.push(ms); },
    });
    expect(submitAnchorPresigns.mock.calls[1][0].nodeUrls).toEqual(['https://b']);
    expect(waits).toEqual([5_000]);
    expect(busy).toEqual([true, false]);
    expect(results.every((result) => result.stored)).toBe(true);
  });

  it('retries the rate limit too', async () => {
    submitAnchorPresigns.mockReset()
      .mockResolvedValueOnce([{ nodeUrl: 'https://a', lotIndex: 0, error: 'RATE_LIMITED' }])
      .mockResolvedValueOnce([{ nodeUrl: 'https://a', lotIndex: 0, duplicate: true }]);
    const results = await submitPresignsWithRetry({ nodeUrls: ['https://a'], listing, wait: async () => undefined });
    expect(submitAnchorPresigns).toHaveBeenCalledTimes(2);
    expect(results).toEqual([{ nodeUrl: 'https://a', lotIndex: 0, duplicate: true }]);
  });

  it('does not retry a presignature a node rejects as invalid', async () => {
    submitAnchorPresigns.mockReset()
      .mockResolvedValue([{ nodeUrl: 'https://a', lotIndex: 0, error: 'ANCHOR_PRESIGN_INVALID' }]);
    const results = await submitPresignsWithRetry({ nodeUrls: ['https://a'], listing, wait: async () => undefined });
    expect(submitAnchorPresigns).toHaveBeenCalledTimes(1);
    expect(results).toEqual([{ nodeUrl: 'https://a', lotIndex: 0, error: 'ANCHOR_PRESIGN_INVALID' }]);
  });

  it('gives up after the last backoff step and returns the last answers', async () => {
    submitAnchorPresigns.mockReset().mockResolvedValue([{ nodeUrl: 'https://a', lotIndex: 0, error: 'PRESIGN_STORE_FULL' }]);
    const results = await submitPresignsWithRetry({ nodeUrls: ['https://a'], listing, wait: async () => undefined });
    expect(submitAnchorPresigns).toHaveBeenCalledTimes(5);
    expect(results[0].error).toBe('PRESIGN_STORE_FULL');
  });
});

describe('anchor presignature outcomes', () => {
  const network = 'regtest' as const;
  const identity = { ownerPk: '42' };
  const revealTxid = 'cd'.repeat(32);
  const twoLots = { revealTxid, presigns: [{ lotIndex: 0, psbt: 'cHNidP8=' }, { lotIndex: 1, psbt: 'cHNidP8=' }] };

  it('keeps a not-yet-confirmed answer queued for the confirmation signal', async () => {
    submitAnchorPresigns.mockReset()
      .mockResolvedValue([{ nodeUrl: 'https://a', lotIndex: 0, error: 'LISTING_NOT_YET_CONFIRMED' }]);
    const results = await submitPresignsWithRetry({ nodeUrls: ['https://a'], listing, wait: async () => undefined });
    expect(submitAnchorPresigns).toHaveBeenCalledTimes(1);
    expect(results).toEqual([{ nodeUrl: 'https://a', lotIndex: 0, error: 'LISTING_NOT_YET_CONFIRMED' }]);
  });

  it('keeps stored and duplicate lots until closed', async () => {
    const { rememberPresigns, readPendingPresigns, settlePresigns } = await import('../src/wallet/anchor-presigns');
    await rememberPresigns(network, identity, twoLots);
    const kept = await settlePresigns(network, identity, revealTxid, [
      { nodeUrl: 'https://a', lotIndex: 0, stored: true },
      { nodeUrl: 'https://b', lotIndex: 0, error: 'LISTING_NOT_YET_CONFIRMED' },
      { nodeUrl: 'https://a', lotIndex: 1, stored: true },
      { nodeUrl: 'https://b', lotIndex: 1, duplicate: true },
    ], 2);
    expect(kept).toEqual({ invalidLots: [] });
    expect((await readPendingPresigns(network, identity))[0].presigns).toEqual(twoLots.presigns);
  });

  // CTO 2026-11-30: one node calling a lot invalid or closed stopped the upload to every node.
  it('stops sending a lot only to the node that called it invalid or closed, and keeps it for the others', async () => {
    const { rememberPresigns, readPendingPresigns, sendsTo, settlePresigns } = await import(
      '../src/wallet/anchor-presigns');
    await rememberPresigns(network, identity, twoLots);
    const settled = await settlePresigns(network, identity, revealTxid, [
      { nodeUrl: 'https://a', lotIndex: 0, error: 'ANCHOR_PRESIGN_INVALID' },
      { nodeUrl: 'https://a', lotIndex: 1, error: 'LISTING_CLOSED' },
    ], 2);
    expect(settled).toEqual({ invalidLots: [0] });
    const [lot0, lot1] = (await readPendingPresigns(network, identity))[0].presigns;
    expect(lot0).toEqual({ ...twoLots.presigns[0], invalidOn: ['https://a'] });
    expect(lot1).toEqual({ ...twoLots.presigns[1], closedOn: ['https://a'] });
    expect([sendsTo(lot0, 'https://a'), sendsTo(lot0, 'https://b'), sendsTo(lot1, 'https://a'),
      sendsTo(lot1, 'https://b')]).toEqual([false, true, false, true]);
  });

  it('drops a lot once most configured nodes call it closed, or every node called it closed or invalid', async () => {
    const { rememberPresigns, readPendingPresigns, settlePresigns } = await import('../src/wallet/anchor-presigns');
    await rememberPresigns(network, identity, twoLots);
    await settlePresigns(network, identity, revealTxid, [
      { nodeUrl: 'https://a', lotIndex: 0, error: 'ANCHOR_PRESIGN_INVALID' },
      { nodeUrl: 'https://a', lotIndex: 1, error: 'LISTING_CLOSED' },
    ], 3);
    await settlePresigns(network, identity, revealTxid, [
      { nodeUrl: 'https://b', lotIndex: 0, error: 'LISTING_CLOSED' },
      { nodeUrl: 'https://b', lotIndex: 1, error: 'LISTING_CLOSED' },
    ], 3);
    // Lot 1: two of three nodes say closed. Lot 0: one invalid and one closed, and the third node may still take it.
    expect((await readPendingPresigns(network, identity))[0].presigns.map((presign) => presign.lotIndex)).toEqual([0]);
    await settlePresigns(network, identity, revealTxid, [
      { nodeUrl: 'https://c', lotIndex: 0, error: 'ANCHOR_PRESIGN_INVALID' },
    ], 3);
    expect(await readPendingPresigns(network, identity)).toEqual([]);
  });

  it('removes a lot when most configured nodes\' status views say it is no longer open', async () => {
    const { rememberPresigns, readPendingPresigns, removeClosedPresigns,
      statusLots } = await import('../src/wallet/anchor-presigns');
    await rememberPresigns(network, identity, twoLots);
    const view = (lot1Status: string) => ({ market: { listings: [{ id: revealTxid, lots: [
      { lotIndex: 0, status: 'open', presigned: false },
      { lotIndex: 1, status: lot1Status, presigned: false },
    ] }] } });
    const node = (nodeUrl: string, lot1Status: string) => ({ nodeUrl, lots: statusLots(view(lot1Status)) });
    // One of two nodes says filled: the lot stays queued for the other.
    await removeClosedPresigns(network, identity, [node('https://a', 'filled'), node('https://b', 'open')], 2);
    expect((await readPendingPresigns(network, identity))[0].presigns)
      .toEqual([twoLots.presigns[0], { ...twoLots.presigns[1], closedOn: ['https://a'] }]);
    await removeClosedPresigns(network, identity, [node('https://b', 'filled')], 2);
    expect((await readPendingPresigns(network, identity))[0].presigns).toEqual([twoLots.presigns[0]]);
  });
});

// CTO 2026-11-30: a queue that browser storage did not take lives only in this page; the page says so, and an older
// stored copy is not read back over it.
describe('a presignature queue browser storage did not take', () => {
  const network = 'regtest' as const;
  const identity = { ownerPk: 'page-only' };
  const revealTxid = '77'.repeat(32);
  afterEach(() => vi.unstubAllGlobals());

  it('is read from this page, not from an older stored copy, and is reported as kept in the page only', async () => {
    const { presignsKeptInPageOnly, readPendingPresigns, rememberPresigns } = await import(
      '../src/wallet/anchor-presigns');
    const stored = new Map<string, string>();
    let full = false;
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (full) throw new DOMException('quota', 'QuotaExceededError');
        stored.set(key, value);
      },
    });
    const first = { revealTxid, presigns: [{ lotIndex: 0, psbt: 'cHNidP8=' }] };
    await rememberPresigns(network, identity, first);
    expect(presignsKeptInPageOnly(network, identity)).toBe(false);
    full = true;
    const second = { revealTxid: '88'.repeat(32), presigns: [{ lotIndex: 0, psbt: 'cHNidP8=' }] };
    await rememberPresigns(network, identity, second);
    expect(await readPendingPresigns(network, identity)).toEqual([first, second]);
    expect(presignsKeptInPageOnly(network, identity)).toBe(true);
    full = false;
    await rememberPresigns(network, identity, second);
    expect(presignsKeptInPageOnly(network, identity)).toBe(false);
  });
});
