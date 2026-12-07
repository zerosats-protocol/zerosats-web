import { describe, expect, it, vi } from 'vitest';
import { submitAnchorPresigns as validatorSubmitAnchorPresigns } from 'zerosats-validator/wallet-api';

const submitAnchorPresigns = vi.fn();
vi.mock('../src/wallet/wallet-browser-loader', () => ({ loadWalletBrowser: async () => ({ submitAnchorPresigns }) }));

const { rememberPresigns } = await import('../src/wallet/anchor-presigns');
const { lotDeliveries, startPresignDelivery } = await import('../src/wallet/anchor-presign-delivery');
const network = 'regtest' as const;
const revealTxid = 'ef'.repeat(32);
const listing = { revealTxid, presigns: [{ lotIndex: 0, psbt: 'cHNidP8=' }, { lotIndex: 1, psbt: 'cHNidP8=' }] };

// A lock manager like navigator.locks: ifAvailable gives null while another tab holds the lock.
function lockManager() {
  const held = new Set<string>();
  return {
    async request(name: string, _options: { ifAvailable: boolean }, task: (lock: unknown) => Promise<void>) {
      if (held.has(name)) return task(null);
      held.add(name);
      try {
        await task({ name });
      } finally {
        held.delete(name);
      }
    },
  };
}

describe('background anchor presignature delivery', () => {
  it('shows each lot as waiting, then delivered or invalid, without the page awaiting the nodes', async () => {
    const identity = { ownerPk: 'seller-1' };
    await rememberPresigns(network, identity, listing);
    let finish = (_value: unknown) => undefined as void;
    submitAnchorPresigns.mockReset().mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const delivery = startPresignDelivery({ network, identity, nodeUrls: ['https://a'], configuredCount: 1, locks: null });
    await vi.waitFor(() => expect(lotDeliveries(revealTxid).get(0)).toBe('waiting'));
    finish([
      { nodeUrl: 'https://a', lotIndex: 0, stored: true },
      { nodeUrl: 'https://a', lotIndex: 1, error: 'ANCHOR_PRESIGN_INVALID' },
    ]);
    await delivery;
    expect([...lotDeliveries(revealTxid)]).toEqual([[0, 'delivered'], [1, 'invalid']]);
  });

  it('delivers from one tab only while another holds the lock', async () => {
    const identity = { ownerPk: 'seller-2' };
    await rememberPresigns(network, identity, listing);
    submitAnchorPresigns.mockReset().mockResolvedValue([
      { nodeUrl: 'https://a', lotIndex: 0, stored: true },
      { nodeUrl: 'https://a', lotIndex: 1, stored: true },
    ]);
    const locks = lockManager();
    await Promise.all([
      startPresignDelivery({ network, identity, nodeUrls: ['https://a'], configuredCount: 1, locks }),
      startPresignDelivery({ network, identity, nodeUrls: ['https://a'], configuredCount: 1, locks }),
    ]);
    expect(submitAnchorPresigns).toHaveBeenCalledTimes(1);
  });

  it('does not start two deliveries in the same page', async () => {
    const identity = { ownerPk: 'seller-same-page' };
    await rememberPresigns(network, identity, listing);
    let finish = (_value: unknown) => undefined as void;
    submitAnchorPresigns.mockReset().mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const first = startPresignDelivery({ network, identity, nodeUrls: ['https://a'], configuredCount: 1, locks: null });
    await vi.waitFor(() => expect(submitAnchorPresigns).toHaveBeenCalledTimes(1));
    await startPresignDelivery({ network, identity, nodeUrls: ['https://a'], configuredCount: 1, locks: null });
    expect(submitAnchorPresigns).toHaveBeenCalledTimes(1);
    finish([
      { nodeUrl: 'https://a', lotIndex: 0, stored: true },
      { nodeUrl: 'https://a', lotIndex: 1, stored: true },
    ]);
    await first;
  });

  it('retries on confirmation immediately after a 409 without waiting ten minutes', async () => {
    vi.useFakeTimers();
    const identity = { ownerPk: 'seller-confirmed' };
    const oneLot = { revealTxid, presigns: [listing.presigns[0]] };
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: { code: 'LISTING_NOT_YET_CONFIRMED' } }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ stored: true }));
    vi.stubGlobal('fetch', fetchImpl);
    submitAnchorPresigns.mockReset().mockImplementation(validatorSubmitAnchorPresigns);
    try {
      await rememberPresigns(network, identity, oneLot);
      await startPresignDelivery({ network, identity, nodeUrls: ['https://a'], configuredCount: 1, locks: null });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      // A node that has not indexed the LIST yet leaves the lot waiting, not failed.
      expect([...lotDeliveries(revealTxid)]).toEqual([[0, 'waiting']]);
      await startPresignDelivery({ network, identity, nodeUrls: ['https://a'], configuredCount: 1, locks: null, confirmed: true });
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      expect([...lotDeliveries(revealTxid)]).toEqual([[0, 'delivered']]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('queues confirmation behind an in-flight upload for the same listing', async () => {
    vi.useFakeTimers();
    const identity = { ownerPk: 'seller-in-flight' };
    await rememberPresigns(network, identity, listing);
    let finish = (_value: unknown) => undefined as void;
    submitAnchorPresigns.mockReset()
      .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce([
        { nodeUrl: 'https://a', lotIndex: 0, stored: true },
        { nodeUrl: 'https://a', lotIndex: 1, stored: true },
      ]);
    try {
      const first = startPresignDelivery({ network, identity, nodeUrls: ['https://a'], configuredCount: 1, locks: null });
      await vi.waitFor(() => expect(submitAnchorPresigns).toHaveBeenCalledTimes(1));
      const confirmed = startPresignDelivery({ network, identity, nodeUrls: ['https://a'], configuredCount: 1, locks: null,
        confirmed: true });
      expect(submitAnchorPresigns).toHaveBeenCalledTimes(1);
      finish([
        { nodeUrl: 'https://a', lotIndex: 0, error: 'LISTING_NOT_YET_CONFIRMED' },
        { nodeUrl: 'https://a', lotIndex: 1, error: 'LISTING_NOT_YET_CONFIRMED' },
      ]);
      await Promise.all([first, confirmed]);
      expect(submitAnchorPresigns).toHaveBeenCalledTimes(2);
      expect([...lotDeliveries(revealTxid)]).toEqual([[0, 'delivered'], [1, 'delivered']]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('resends only the missing lot to the node reporting presigned false', async () => {
    const identity = { ownerPk: 'seller-missing-node' };
    await rememberPresigns(network, identity, listing);
    submitAnchorPresigns.mockReset().mockResolvedValue([
      { nodeUrl: 'https://b', lotIndex: 1, stored: true },
    ]);
    const statusView = (firstPresigned: boolean, secondPresigned: boolean) => ({ market: { listings: [
      { id: revealTxid, lots: [
        { lotIndex: 0, status: 'open', presigned: firstPresigned },
        { lotIndex: 1, status: 'open', presigned: secondPresigned },
      ] },
    ] } });
    await startPresignDelivery({ network, identity, nodeUrls: ['https://a', 'https://b'], configuredCount: 2, locks: null,
      nodeStatuses: [
        { nodeUrl: 'https://a', statusView: statusView(true, true) },
        { nodeUrl: 'https://b', statusView: statusView(true, false) },
      ] });
    expect(submitAnchorPresigns).toHaveBeenCalledTimes(1);
    // One submission round: the validator does not wait ten minutes to retry LISTING_NOT_YET_CONFIRMED.
    expect(submitAnchorPresigns).toHaveBeenCalledWith({
      nodeUrls: ['https://b'], revealTxid, presigns: [{ lotIndex: 1, psbt: 'cHNidP8=' }], maxRounds: 1,
    });
  });

  // CTO 2026-11-30: one node's INVALID or CLOSED no longer drops the lot for the other nodes.
  it('keeps sending a lot to the nodes that took no final answer on it', async () => {
    const identity = { ownerPk: 'seller-per-node' };
    await rememberPresigns(network, identity, listing);
    const nodeUrls = ['https://a', 'https://b'];
    submitAnchorPresigns.mockReset().mockResolvedValueOnce([
      { nodeUrl: 'https://a', lotIndex: 0, error: 'ANCHOR_PRESIGN_INVALID' },
      { nodeUrl: 'https://b', lotIndex: 0, error: 'LISTING_NOT_YET_CONFIRMED' },
      { nodeUrl: 'https://a', lotIndex: 1, stored: true },
      { nodeUrl: 'https://b', lotIndex: 1, error: 'LISTING_NOT_YET_CONFIRMED' },
    ]).mockResolvedValue([]);
    await startPresignDelivery({ network, identity, nodeUrls, configuredCount: 2, locks: null });
    await startPresignDelivery({ network, identity, nodeUrls, configuredCount: 2, locks: null, confirmed: true });
    const [lot0, lot1] = listing.presigns;
    expect(submitAnchorPresigns.mock.calls.slice(1).map(([call]) => [call.nodeUrls, call.presigns])).toEqual([
      [['https://a'], [lot1]],
      [['https://b'], [{ ...lot0, invalidOn: ['https://a'] }, lot1]],
    ]);
  });
});
