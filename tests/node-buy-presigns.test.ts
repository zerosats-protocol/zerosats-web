import { describe, expect, it, vi } from 'vitest';

const attachAnchorPresigs = vi.fn();
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: async () => ({ attachAnchorPresigs }),
}));

import { verifiedBuyLots } from '../src/wallet/node-market-transactions';

describe('BUY anchor presignatures', () => {
  const listingTxid = 'ab'.repeat(32);
  const selectedIds = [`${listingTxid}:0`];
  const statusView = { market: { listings: [{ id: listingTxid, lots: [{ lotIndex: 0, status: 'open' }] }] } };

  it('accepts a lot verified locally from one of two agreeing nodes', async () => {
    attachAnchorPresigs.mockReset().mockResolvedValueOnce([]).mockResolvedValueOnce([0]);
    expect(await verifiedBuyLots(selectedIds, ['https://a', 'https://b'], statusView))
      .toEqual([{ listingTxid, lotIndex: 0 }]);
    expect(attachAnchorPresigs).toHaveBeenNthCalledWith(2,
      { nodeUrl: 'https://b', statusView, listingTxid });
  });

  it('uses the existing unavailable code when neither node has a verified presignature', async () => {
    attachAnchorPresigs.mockReset().mockResolvedValue([]);
    await expect(verifiedBuyLots(selectedIds, ['https://a', 'https://b'], statusView))
      .rejects.toMatchObject({ code: 'ANCHOR_PRESIGNS_UNAVAILABLE' });
    expect(attachAnchorPresigs).toHaveBeenCalledTimes(2);
  });

  it('can use a verified copy when another node cannot serve its endpoint', async () => {
    attachAnchorPresigs.mockReset().mockRejectedValueOnce(new Error('node answered 503'))
      .mockResolvedValueOnce([0]);
    expect(await verifiedBuyLots(selectedIds, ['https://a', 'https://b'], statusView))
      .toEqual([{ listingTxid, lotIndex: 0 }]);
  });
});
