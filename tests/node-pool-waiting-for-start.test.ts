import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A waiting node reports its start height, which must be this build's; the test runs on regtest, whose start is 0.
vi.mock('../src/node/network-params', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/node/network-params')>(),
  mintStartHeight: () => 336_130,
}));
import { NodeApiClient } from '../src/api/node-client';
import { createNodePool, SYNCING_STATUS_WAIT_MS } from '../src/api/node-pool';

const TIP = 335_622;
type Answer = { afterMs: number; status?: number; body: unknown };

const waitingStatus = { syncing: true, progress: {
  initialblockdownload: false, blocks: TIP, headers: TIP, requiredStartHeight: 336_130,
} };
const syncingStatus = { syncing: true, progress: { ...waitingStatus.progress, blocks: TIP - 500 } };
const syncingParams = { status: 503, body: { error: { code: 'NODE_SYNCING', message: 'syncing' } } };

function client(url: string, answers: { status: Answer; params: Answer }) {
  return new NodeApiClient(url, {
    fetcher: async (input) => {
      const answer = new URL(String(input)).pathname === '/status' ? answers.status : answers.params;
      await new Promise((resolve) => setTimeout(resolve, answer.afterMs));
      return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
    },
    timeoutMs: 60_000,
    firstContact: { timeoutMs: 60_000, retryDelaysMs: [] },
    retryDelaysMs: [],
  });
}

// The warnings of one check, and how long the check took.
async function check(...clients: NodeApiClient[]) {
  const pool = createNodePool([], { network: 'regtest', clients, order: (count) => [...Array(count).keys()] });
  const startedAt = Date.now();
  const checking = pool.checkEachNode().then(({ warnings }) => ({ warnings, tookMs: Date.now() - startedAt }));
  await vi.runAllTimersAsync();
  return checking;
}

const waitingWarning = (url: string) => ({ url, code: 'NODE_WAITING_FOR_START', tipHeight: TIP });

describe('a node whose /params says syncing before the mint start', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each([
    ['/params first', 166, 97],
    ['/status first', 97, 166],
  ])('is waiting when /status says so: %s', async (_order, statusMs, paramsMs) => {
    const answers = { status: { afterMs: statusMs, body: waitingStatus }, params: { afterMs: paramsMs, ...syncingParams } };
    const { warnings } = await check(client('http://one.test', answers), client('http://two.test', answers));
    expect(warnings).toEqual([waitingWarning('http://one.test'), waitingWarning('http://two.test')]);
  });

  it('is syncing when /status says that, in either order', async () => {
    for (const [statusMs, paramsMs] of [[166, 97], [97, 166]]) {
      const { warnings } = await check(client('http://node.test', {
        status: { afterMs: statusMs, body: syncingStatus }, params: { afterMs: paramsMs, ...syncingParams },
      }));
      expect(warnings).toEqual([{ url: 'http://node.test', code: 'NODE_SYNCING' }]);
    }
  });

  it('is reported with what is wrong with /status', async () => {
    const otherStart = { ...waitingStatus, progress: { ...waitingStatus.progress, requiredStartHeight: 337_000 } };
    const { warnings } = await check(client('http://node.test', {
      status: { afterMs: 166, body: otherStart }, params: { afterMs: 97, ...syncingParams },
    }));
    expect(warnings).toEqual([
      { url: 'http://node.test', code: 'STATUS_VIEW_MISMATCH', field: 'progress.requiredStartHeight' },
    ]);
  });

  it('keeps any other /params error, at once', async () => {
    const { warnings, tookMs } = await check(client('http://node.test', {
      status: { afterMs: 3_000, body: waitingStatus },
      params: { afterMs: 97, status: 400, body: { error: { code: 'BAD_REQUEST', message: 'no' } } },
    }));
    expect(warnings).toEqual([{ url: 'http://node.test', code: 'BAD_REQUEST' }]);
    expect(tookMs).toBeLessThan(200);
  });

  it('is syncing when /status stays silent, after a bounded wait', async () => {
    const { warnings, tookMs } = await check(client('http://node.test', {
      status: { afterMs: 30_000, body: waitingStatus }, params: { afterMs: 97, ...syncingParams },
    }));
    expect(warnings).toEqual([{ url: 'http://node.test', code: 'NODE_SYNCING' }]);
    expect(tookMs).toBe(97 + SYNCING_STATUS_WAIT_MS);
  });
});
