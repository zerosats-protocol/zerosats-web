import { describe, expect, it, vi } from 'vitest';
import { NodeApiClient, NodeApiError, NodeWaitingForStartError } from '../src/api/node-client';
import { nodeSyncingError } from '../src/api/node-client-validation';
import { awaitNodeHeight } from '../src/wallet/regtest-browser-tx';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('node syncing responses', () => {
  it('maps a successful /status syncing body to NODE_SYNCING without marking offline', async () => {
    const fetcher = vi.fn(async () => jsonResponse({ syncing: true }));
    const client = new NodeApiClient('http://node.test', { fetcher, retryDelaysMs: [1, 2] });

    await expect(client.status()).rejects.toMatchObject({ code: 'NODE_SYNCING' });

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(client.isOffline).toBe(false);
  });

  it('maps an HTTP 503 NODE_SYNCING response to NODE_SYNCING without retrying', async () => {
    const fetcher = vi.fn(async () => jsonResponse({ error: { code: 'NODE_SYNCING', message: 'syncing' } }, 503));
    const client = new NodeApiClient('http://node.test', { fetcher, retryDelaysMs: [1, 2] });

    await expect(client.status()).rejects.toMatchObject({ code: 'NODE_SYNCING', status: 503 });

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(client.isOffline).toBe(false);
  });

  it('waits through NODE_SYNCING and returns when the node reaches the requested height', async () => {
    vi.useFakeTimers();
    const status = vi.fn()
      .mockRejectedValueOnce(new NodeApiError('NODE_SYNCING', 'syncing', 503))
      .mockResolvedValueOnce({ height: 42 });
    const node = { status } as unknown as NodeApiClient;

    try {
      const waiting = awaitNodeHeight(node, 42);
      await vi.advanceTimersByTimeAsync(250);
      await expect(waiting).resolves.toBeUndefined();
      expect(status).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a node that waits for the mint start height', () => {
  // The start this build was made with comes from the validator's parameters; these tests give it explicitly.
  const bundledStart = 330_980;
  const caughtUp = {
    initialblockdownload: false, blocks: 330_404, headers: 330_404, requiredStartHeight: bundledStart,
  };
  const classify = (progress: unknown) => nodeSyncingError('/status', { syncing: true, progress }, 200, bundledStart);

  it('is not syncing when it has every Bitcoin block and waits for this build\'s start, still ahead', () => {
    expect(classify(caughtUp)).toBeInstanceOf(NodeWaitingForStartError);
    expect(classify(caughtUp)).toMatchObject({ code: 'NODE_WAITING_FOR_START', tipHeight: 330_404 });
    expect(classify({ ...caughtUp, blocks: bundledStart - 1, headers: bundledStart - 1 }))
      .toMatchObject({ code: 'NODE_WAITING_FOR_START' });
  });

  it('is a protocol mismatch when the node waits for another start height than this build\'s', () => {
    expect(classify({ ...caughtUp, requiredStartHeight: bundledStart + 1 }))
      .toMatchObject({ code: 'STATUS_VIEW_MISMATCH', field: 'progress.requiredStartHeight' });
    expect(classify({ ...caughtUp, requiredStartHeight: 329_281 }))
      .toMatchObject({ code: 'STATUS_VIEW_MISMATCH' });
  });

  it('is not waiting once the tip has reached this build\'s start: that is syncing', () => {
    expect(classify({ ...caughtUp, blocks: bundledStart, headers: bundledStart }))
      .toMatchObject({ code: 'NODE_SYNCING' });
    expect(classify({ ...caughtUp, blocks: bundledStart + 5, headers: bundledStart + 5 }))
      .toMatchObject({ code: 'NODE_SYNCING' });
  });

  it('still syncs while it is behind Bitcoin or the progress is incomplete', () => {
    expect(classify({ ...caughtUp, blocks: 330_000 })).toMatchObject({ code: 'NODE_SYNCING' });
    expect(classify({ ...caughtUp, initialblockdownload: true })).toMatchObject({ code: 'NODE_SYNCING' });
    expect(classify(undefined)).toMatchObject({ code: 'NODE_SYNCING' });
    expect(classify({ initialblockdownload: false, blocks: 1, headers: 1 })).toMatchObject({ code: 'NODE_SYNCING' });
    expect(nodeSyncingError('/status', { syncing: true, progress: caughtUp }, 200, null))
      .toMatchObject({ code: 'NODE_SYNCING' });
  });
});
