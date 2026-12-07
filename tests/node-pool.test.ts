import { describe, expect, it, vi } from 'vitest';

// The pool test below needs the bundled mint start of a signet build; the test runs on regtest, whose start is 0.
vi.mock('../src/node/network-params', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/node/network-params')>(),
  mintStartHeight: () => 330_980,
}));
import { nodeParamsView } from './helpers/node-params-view';
import * as consensusParams from 'zerosats-validator/consensus/params';
import { NodeApiClient } from '../src/api/node-client';
import { createNodePool, findAgreedRoot, FULL_CHECK_GRACE_MS, shuffledOrder } from '../src/api/node-pool';
import recordedStatus from './fixtures/node-api-regtest/status.json';
import { CURRENT_V2 } from './helpers/two-node-fetch';

const paramsView = nodeParamsView();

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200 });
}

function clientWithRoot(url: string, root: string | null, options: {
  network?: string;
  paramsValid?: boolean;
  digestAvailable?: boolean;
  height?: number;
} = {}) {
  const height = options.height ?? 10;
  return new NodeApiClient(url, {
    fetcher: async (input) => {
      const path = new URL(String(input)).pathname;
      if (path === '/status') {
        return jsonResponse({ network: options.network ?? 'regtest', height, ruleVersion: 1,
          stateRoot: 'a'.repeat(64), market: null, protocol: recordedStatus.protocol, stats: recordedStatus.stats,
          syncStoppedAtHeight: null });
      }
      if (path === '/params') {
        const params = options.paramsValid === false
          ? { ...paramsView, ATOMIC_PER_ZSAT: '1' }
          : paramsView;
        return jsonResponse(params);
      }
      if (path === `/digests/${height}`) {
        if (options.digestAvailable === false) throw new TypeError('network');
        return jsonResponse({ height, localRoot: root, digests: [] });
      }
      return jsonResponse({});
    },
    retryDelaysMs: [],
  });
}

const configuredOrder = (count: number) => Array.from({ length: count }, (_value, index) => index);

describe('NodePool', () => {
  it('warns that a caught-up node waits for the mint start, and keeps a lagging node as syncing', async () => {
    const statusClient = (url: string, blocks: number) => new NodeApiClient(url, {
      fetcher: async () => jsonResponse({ syncing: true, progress: {
        initialblockdownload: false, blocks, headers: 330_404, requiredStartHeight: 330_980,
      } }),
      retryDelaysMs: [1],
    });
    const pool = createNodePool([], {
      network: 'signet',
      order: configuredOrder,
      clients: [statusClient('http://waiting.test', 330_404), statusClient('http://behind.test', 330_000)],
    });
    const checked = await pool.checkEachNode();
    expect(checked.nodes).toEqual([]);
    expect(checked.warnings).toEqual([
      { url: 'http://waiting.test', code: 'NODE_WAITING_FOR_START', tipHeight: 330_404 },
      { url: 'http://behind.test', code: 'NODE_SYNCING' },
    ]);
  });

  it('excludes protocol-invalid, unavailable, and digest-disagreeing nodes', async () => {
    const pool = createNodePool([], {
      network: 'regtest',
      order: configuredOrder,
      clients: [
        clientWithRoot('http://good.test', 'a'.repeat(64)),
        clientWithRoot('http://good-2.test', 'a'.repeat(64)),
        clientWithRoot('http://wrong.test', 'b'.repeat(64)),
        clientWithRoot('http://protocol.test', 'c'.repeat(64), { network: 'signet' }),
        clientWithRoot('http://params.test', 'd'.repeat(64), { paramsValid: false }),
        clientWithRoot('http://digest-offline.test', 'e'.repeat(64), { digestAvailable: false }),
      ],
    });
    const checked = await pool.checkEachNode();
    expect(checked.nodes.map((node) => node.url)).toEqual([
      'http://good.test', 'http://good-2.test', 'http://wrong.test', 'http://digest-offline.test',
    ]);
    expect(checked.warnings).toContainEqual({
      url: 'http://params.test', code: 'STATUS_VIEW_MISMATCH', field: 'params.ATOMIC_PER_ZSAT',
    });
    const result = await pool.compareDigests(checked.nodes);
    expect(result.acceptedNodes.map((node) => node.url)).toEqual(['http://good.test', 'http://good-2.test']);
    // The nodes left out, with the reason: the digest read failed, or the root differs.
    expect(result.warnings).toEqual([
      { url: 'http://digest-offline.test', code: 'OFFLINE' },
      { url: 'http://wrong.test', code: 'DIGEST_MISMATCH' },
    ]);
  });

  it('accepts the root two thirds of the nodes agree on, whichever node answers first', async () => {
    const pool = createNodePool([], {
      network: 'regtest',
      order: configuredOrder,
      clients: [
        clientWithRoot('http://first.test', 'a'.repeat(64)),
        clientWithRoot('http://second.test', 'b'.repeat(64)),
        clientWithRoot('http://third.test', 'b'.repeat(64)),
      ],
    });
    const result = await pool.compareDigests((await pool.checkEachNode()).nodes);
    expect(result.acceptedNodes.map((node) => node.url)).toEqual(['http://second.test', 'http://third.test']);
    expect(result.warnings).toEqual([{ url: 'http://first.test', code: 'DIGEST_MISMATCH' }]);
    expect(result.writesPaused).toBe(false);
  });

  it('accepts a single configured node: there is nothing for it to disagree with', async () => {
    const pool = createNodePool([], {
      network: 'regtest',
      order: configuredOrder,
      clients: [clientWithRoot('http://only.test', 'a'.repeat(64))],
    });
    const result = await pool.compareDigests((await pool.checkEachNode()).nodes);
    expect(result.acceptedNodes.map((node) => node.url)).toEqual(['http://only.test']);
    expect(result.writesPaused).toBe(false);
    expect(result.warnings).toEqual([]);
  });

  it('accepts both of two nodes that agree', async () => {
    const pool = createNodePool([], {
      network: 'regtest',
      order: configuredOrder,
      clients: [
        clientWithRoot('http://first.test', 'a'.repeat(64)),
        clientWithRoot('http://second.test', 'a'.repeat(64)),
      ],
    });
    const result = await pool.compareDigests((await pool.checkEachNode()).nodes);
    expect(result.acceptedNodes.map((node) => node.url)).toEqual(['http://first.test', 'http://second.test']);
    expect(result.warnings).toEqual([]);
    expect(result.writesPaused).toBe(false);
  });

  it('trusts no node and pauses writes when two nodes disagree', async () => {
    const pool = createNodePool([], {
      network: 'regtest',
      order: configuredOrder,
      clients: [
        clientWithRoot('http://first.test', 'a'.repeat(64)),
        clientWithRoot('http://second.test', 'b'.repeat(64)),
      ],
    });
    const result = await pool.compareDigests((await pool.checkEachNode()).nodes);
    expect(result.acceptedNodes).toEqual([]);
    expect(result.warnings).toEqual([{ url: '', code: 'NODE_DISAGREEMENT' }]);
    expect(result.writesPaused).toBe(true);
  });

  // Fable review 13, L-3: no agreed root only because a node has no root yet reads as syncing, not as disagreeing.
  it('pauses writes and reports syncing when the nodes with a root agree and another has none yet', async () => {
    const pool = createNodePool([], {
      network: 'regtest',
      order: configuredOrder,
      clients: [clientWithRoot('http://first.test', 'a'.repeat(64)), clientWithRoot('http://empty.test', null)],
    });
    const result = await pool.compareDigests((await pool.checkEachNode()).nodes);
    expect(result.acceptedNodes).toEqual([]);
    expect(result.warnings).toEqual([{ url: '', code: 'NODE_SYNCING' }]);
    expect(result.writesPaused).toBe(true);
  });

  it('still reports a disagreement when two roots differ, even beside a node with none yet', async () => {
    const pool = createNodePool([], {
      network: 'regtest',
      order: configuredOrder,
      clients: [clientWithRoot('http://first.test', 'a'.repeat(64)), clientWithRoot('http://second.test', 'b'.repeat(64)),
        clientWithRoot('http://empty.test', null)],
    });
    const result = await pool.compareDigests((await pool.checkEachNode()).nodes);
    expect(result.warnings).toEqual([{ url: '', code: 'NODE_DISAGREEMENT' }]);
    expect(result.writesPaused).toBe(true);
  });

  it('accepts nodes that all have no state yet at that height', async () => {
    const pool = createNodePool([], {
      network: 'regtest',
      order: configuredOrder,
      clients: [clientWithRoot('http://empty.test', null), clientWithRoot('http://empty-2.test', null)],
    });
    const result = await pool.compareDigests((await pool.checkEachNode()).nodes);
    expect(result.acceptedNodes.map((node) => node.url)).toEqual(['http://empty.test', 'http://empty-2.test']);
    expect(result.writesPaused).toBe(false);
  });
});

describe('node agreement rule', () => {
  it('needs at least two thirds of the answering nodes on one root', () => {
    const rootA = 'a'.repeat(64);
    const rootB = 'b'.repeat(64);
    expect(findAgreedRoot([rootA])).toBe(rootA);
    expect(findAgreedRoot([rootA, rootA])).toBe(rootA);
    expect(findAgreedRoot([rootA, rootB])).toBeUndefined();
    expect(findAgreedRoot([rootA, rootA, rootB])).toBe(rootA);
    expect(findAgreedRoot([rootA, rootA, rootB, rootB])).toBeUndefined();
    expect(findAgreedRoot([rootA, null])).toBeUndefined();
    expect(findAgreedRoot([null, null])).toBeNull();
  });

  it('shuffles node order into a permutation of all configured nodes', () => {
    const order = shuffledOrder(10);
    expect([...order].sort((left, right) => left - right)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(shuffledOrder(0)).toEqual([]);
  });
  it('lists the nodes of a full check in the order they answered, the nodes in the configured order', async () => {
    const slow = clientWithRoot('http://slow.test', 'a'.repeat(64));
    const fast = clientWithRoot('http://fast.test', 'a'.repeat(64));
    const slowStatus = slow.status.bind(slow);
    slow.status = async (options) => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return slowStatus(options);
    };
    const pool = createNodePool([], { network: 'regtest', order: configuredOrder, clients: [slow, fast] });
    const checked = await pool.checkEachNode();
    expect(checked.nodes.map((node) => node.url)).toEqual(['http://slow.test', 'http://fast.test']);
    expect(checked.answerOrder).toEqual(['http://fast.test', 'http://slow.test']);
  });

  // Seventeenth Fable review: a node that hangs held every full check for its requests' timeouts and retries.
  it('stops a full check waiting for a node silent FULL_CHECK_GRACE_MS after the first answer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // Lets the answering node's (real, non-timer) response handling run.
    const settle = async () => {
      for (let turn = 0; turn < 50; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    };
    try {
      const hung = clientWithRoot('http://hung.test', 'a'.repeat(64));
      hung.status = () => new Promise(() => undefined);
      const answering = clientWithRoot('http://answering.test', 'a'.repeat(64));
      // The grace starts only with a node its own answer keeps in: a current rule-version-2 node.
      const answeringStatus = answering.status.bind(answering);
      answering.status = async (options) => ({ ...await answeringStatus(options), ruleVersion: 2,
        upgrade: CURRENT_V2 } as Awaited<ReturnType<typeof answeringStatus>>);
      const pool = createNodePool([], { network: 'regtest', order: configuredOrder, clients: [hung, answering] });
      let checked: Awaited<ReturnType<typeof pool.checkEachNode>> | null = null;
      const check = pool.checkEachNode().then((result) => { checked = result; });
      await settle();
      await vi.advanceTimersByTimeAsync(FULL_CHECK_GRACE_MS - 1);
      expect(checked).toBeNull();
      await vi.advanceTimersByTimeAsync(2);
      await check;
      expect(checked!.nodes.map((node) => node.url)).toEqual(['http://answering.test']);
      expect(checked!.answeredCount).toBe(1);
      expect(checked!.warnings).toEqual([{ url: 'http://hung.test', code: 'NODE_SLOW' }]);
      // The digest read of the full check does not wait for a hung node either.
      const [kept] = checked!.nodes;
      const hungDigest = { ...kept, url: 'http://hung-digest.test',
        client: { digests: () => new Promise(() => undefined) } } as unknown as typeof kept;
      const comparison = pool.compareDigests([hungDigest, kept]);
      await settle();
      await vi.advanceTimersByTimeAsync(FULL_CHECK_GRACE_MS + 1);
      await expect(comparison).resolves.toMatchObject({ acceptedNodes: [kept], writesPaused: false });
    } finally {
      vi.useRealTimers();
    }
  });
});
