import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readPendingPresigns: vi.fn(),
  startPresignDelivery: vi.fn(),
  getActiveDerivedWallet: vi.fn(),
  getAgreeingNodesForWallet: vi.fn(),
}));
vi.mock('../src/api/node-data-source', () => ({
  isNodeDataSource: true,
  getAgreeingNodesForWallet: mocks.getAgreeingNodesForWallet,
}));
vi.mock('../src/wallet/anchor-presigns', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/anchor-presigns')>(),
  readPendingPresigns: mocks.readPendingPresigns,
}));
vi.mock('../src/wallet/anchor-presign-delivery', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/anchor-presign-delivery')>(),
  startPresignDelivery: mocks.startPresignDelivery,
}));
vi.mock('../src/wallet/key-derivation', () => ({ getActiveDerivedWallet: mocks.getActiveDerivedWallet }));

import { readPresignStatus, resumePresignDelivery } from '../src/wallet/resume-presign-delivery';

describe('market page presign resumption', () => {
  it('starts queued upload with the active network, identity and agreeing node URLs', async () => {
    mocks.getActiveDerivedWallet.mockReturnValue({ ownerPk: 'seller-public-key' });
    mocks.readPendingPresigns.mockResolvedValue([{ revealTxid: 'ab'.repeat(32), presigns: [
      { lotIndex: 0, psbt: 'cHNidP8=' },
    ] }]);
    mocks.getAgreeingNodesForWallet.mockResolvedValue({ configuredUrls: ['https://node-a', 'https://node-b'], nodes: [
      { client: { url: 'https://node-a', statusViewRaw: async () => ({ market: { listings: [] } }) } },
      { client: { url: 'https://node-b', statusViewRaw: async () => ({ market: { listings: [] } }) } },
    ] });
    mocks.startPresignDelivery.mockResolvedValue(undefined);
    await resumePresignDelivery();
    expect(mocks.startPresignDelivery).toHaveBeenCalledWith({
      network: 'regtest', identity: { ownerPk: 'seller-public-key' },
      nodeUrls: ['https://node-a', 'https://node-b'],
      nodeStatuses: [
        { nodeUrl: 'https://node-a', statusView: { market: { listings: [] } } },
        { nodeUrl: 'https://node-b', statusView: { market: { listings: [] } } },
      ],
    });
  });

  it('immediately starts the queued upload when a refreshed page sees a confirmed unsigned lot', async () => {
    const revealTxid = 'cd'.repeat(32);
    const statusView = { market: { listings: [{ id: revealTxid, lots: [
      { lotIndex: 0, status: 'open', presigned: false },
    ] }] } };
    mocks.getActiveDerivedWallet.mockReturnValue({ ownerPk: 'seller-confirmed-after-refresh' });
    mocks.readPendingPresigns.mockResolvedValue([{ revealTxid, presigns: [
      { lotIndex: 0, psbt: 'cHNidP8=' },
    ] }]);
    mocks.getAgreeingNodesForWallet.mockResolvedValue({ configuredUrls: ['https://node-a'], nodes: [
      { client: { url: 'https://node-a', statusViewRaw: async () => statusView } },
    ] });
    mocks.startPresignDelivery.mockClear().mockResolvedValue(undefined);
    await resumePresignDelivery();
    expect(mocks.startPresignDelivery).toHaveBeenCalledTimes(1);
    expect(mocks.startPresignDelivery).toHaveBeenCalledWith({
      network: 'regtest', identity: { ownerPk: 'seller-confirmed-after-refresh' },
      nodeUrls: ['https://node-a'], nodeStatuses: [{ nodeUrl: 'https://node-a', statusView }],
    });
  });

  // Fable fourth review 2026-11-29 L-3 and L-4: one node's /status-view failing no longer fails the round, and a
  // retry tells how many presignatures it uploads.
  describe('when one of two nodes does not answer /status-view', () => {
    const revealTxid = 'ef'.repeat(32);
    const statusOf = (presigned: boolean) => ({ market: { listings: [{ id: revealTxid, lots: [
      { lotIndex: 0, status: 'open', presigned },
    ] }] } });
    function nodesWhereAnswering(presigned: boolean) {
      mocks.getActiveDerivedWallet.mockReturnValue({ ownerPk: 'seller-one-node-silent' });
      mocks.readPendingPresigns.mockResolvedValue([{ revealTxid, presigns: [{ lotIndex: 0, psbt: 'cHNidP8=' }] }]);
      mocks.getAgreeingNodesForWallet.mockResolvedValue({ configuredCount: 2,
        configuredUrls: ['https://node-a', 'https://node-b'], nodes: [
        { client: { url: 'https://node-a', statusViewRaw: async () => statusOf(presigned) } },
        { client: { url: 'https://node-b', statusViewRaw: async () => { throw new TypeError('Failed to fetch'); } } },
      ] });
      mocks.startPresignDelivery.mockClear().mockResolvedValue(undefined);
    }

    it('reads the answering node and uploads to it what it lacks', async () => {
      nodesWhereAnswering(false);
      const status = await readPresignStatus();
      expect(status).toEqual({ nodeUrls: ['https://node-a', 'https://node-b'], silentNodeUrls: ['https://node-b'],
        nodeStatuses: [{ nodeUrl: 'https://node-a', statusView: statusOf(false) }], configuredCount: 2 });
      await expect(resumePresignDelivery(status)).resolves.toMatchObject({ uploads: 1 });
      expect(mocks.startPresignDelivery).toHaveBeenCalledWith(expect.objectContaining({ configuredCount: 2,
        nodeStatuses: [{ nodeUrl: 'https://node-a', statusView: statusOf(false) }] }));
    });

    it('has nothing to upload when the answering node already holds the presignature', async () => {
      nodesWhereAnswering(true);
      await expect(resumePresignDelivery()).resolves.toMatchObject({ uploads: 0 });
    });

    it('fails the read when no node answers', async () => {
      mocks.getAgreeingNodesForWallet.mockResolvedValue({ configuredCount: 1, configuredUrls: ['https://node-b'],
        nodes: [
        { client: { url: 'https://node-b', statusViewRaw: async () => { throw new TypeError('Failed to fetch'); } } },
      ] });
      await expect(readPresignStatus()).rejects.toThrow('no agreeing node answered');
    });
  });
});
