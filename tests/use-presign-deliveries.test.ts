import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The presignature round of My listings (use-presign-deliveries.ts) run for real through a minimal hook runner (unit
// tests have no DOM; the runner is the one of market-recovers-after-node-restart.test.ts), with the nodes, the queue
// and the upload given. Fable fifth review 2026-11-29: each queued listing's upload answer started another full
// /status-view read (L-A); a wallet with nothing queued heard "upload unavailable" every minute while no node answered
// (L-B); a retry during an upload said nothing (L-C).
const runner = vi.hoisted(() => {
  const state = {
    slots: [] as unknown[],
    effectDeps: [] as (readonly unknown[] | undefined)[],
    cleanups: [] as ((() => void) | undefined)[],
    pending: [] as (() => void)[],
    index: 0,
  };
  const changed = (previous: readonly unknown[] | undefined, next: readonly unknown[] | undefined) => !previous
    || !next || previous.length !== next.length || previous.some((value, index) => !Object.is(value, next[index]));
  const resolve = (value: unknown, previous?: unknown) => (
    typeof value === 'function' ? (value as (previous: unknown) => unknown)(previous) : value);
  return {
    state,
    useState(initial: unknown) {
      const slot = state.index++;
      if (!(slot in state.slots)) state.slots[slot] = resolve(initial);
      return [state.slots[slot], (next: unknown) => { state.slots[slot] = resolve(next, state.slots[slot]); }];
    },
    useRef(initial: unknown) {
      const slot = state.index++;
      if (!(slot in state.slots)) state.slots[slot] = { current: initial };
      return state.slots[slot];
    },
    useEffect(effect: () => void | (() => void), deps?: readonly unknown[]) {
      const slot = state.index++;
      if (!changed(state.effectDeps[slot], deps)) return;
      state.effectDeps[slot] = deps;
      state.pending.push(() => {
        state.cleanups[slot]?.();
        state.cleanups[slot] = effect() ?? undefined;
      });
    },
    render<T>(hook: () => T): T {
      state.index = 0;
      const result = hook();
      state.pending.splice(0).forEach((run) => run());
      return result;
    },
    unmount() {
      state.cleanups.forEach((cleanup) => cleanup?.());
      Object.assign(state, { slots: [], effectDeps: [], cleanups: [], pending: [], index: 0 });
    },
  };
});

const node = vi.hoisted(() => ({
  statusReads: 0, offline: false, pending: [] as Array<{ revealTxid: string; presigns: unknown[] }>,
  uploads: [] as string[], gate: Promise.resolve(), readGate: Promise.resolve(),
}));
const listing = (index: number) => ({ revealTxid: index.toString(16).padStart(64, '0'),
  presigns: [{ lotIndex: 0, psbt: 'cHNidP8=' }] });
// Node a holds every queued lot's presignature, node b those uploaded to it. Like a real node, each answers
// /status-view from a cache for a second after a read (validator node-api RESPONSE_CACHE_MS).
const holdsOn = (url: string, revealTxid: string) => url === 'https://a.test'
  || node.uploads.includes(`${url}:${revealTxid.slice(-1)}`);
const statusView = (url: string) => ({ market: { listings: node.pending.map((entry) => ({ id: entry.revealTxid,
  lots: [{ lotIndex: 0, status: 'open', presigned: holdsOn(url, entry.revealTxid) }] })) } });
const cachedAnswers = new Map<string, { at: number; answer: unknown }>();
const nodeAt = (url: string) => ({ client: { url, statusViewRaw: async () => {
  node.statusReads += 1;
  await node.readGate;
  if (node.offline) throw new TypeError('Failed to fetch');
  const cached = cachedAnswers.get(url);
  if (cached && Date.now() - cached.at < 1_000) return cached.answer;
  const answer = statusView(url);
  cachedAnswers.set(url, { at: Date.now(), answer });
  return answer;
} } });

vi.mock('preact/hooks', () => ({ useState: runner.useState, useRef: runner.useRef, useEffect: runner.useEffect }));
vi.mock('../src/api/node-data-source', () => ({
  isNodeDataSource: true,
  getAgreeingNodesForWallet: async () => ({ nodes: [nodeAt('https://a.test'), nodeAt('https://b.test')],
    configuredCount: 2, configuredUrls: ['https://a.test', 'https://b.test'] }),
}));
const wallet = vi.hoisted(() => ({ ownerPk: 'seller', queueReads: [] as string[] }));
vi.mock('../src/wallet/key-derivation', () => ({ getActiveDerivedWallet: () => ({ ownerPk: wallet.ownerPk }) }));
vi.mock('../src/wallet/anchor-presigns', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/anchor-presigns')>(),
  readPendingPresigns: async (_network: unknown, identity: { ownerPk: string }) => {
    wallet.queueReads.push(identity.ownerPk);
    return node.pending;
  },
  removeClosedPresigns: async () => undefined,
  settlePresigns: async () => ({ invalidLots: [] }),
  submitPresignsWithRetry: async (options: { nodeUrls: string[]; listing: { revealTxid: string } }) => {
    await node.gate;
    node.uploads.push(`${options.nodeUrls.join()}:${options.listing.revealTxid.slice(-1)}`);
    return [{ nodeUrl: options.nodeUrls[0], lotIndex: 0, stored: true }];
  },
}));

const { PRESIGN_REREAD_DELAY_MS, usePresignDeliveries } = await import('../src/market/use-presign-deliveries');

let unavailable = 0;
const presignRound = () => runner.render(() => usePresignDeliveries('true:mine', () => { unavailable += 1; }));
const settle = async () => {
  for (let pass = 0; pass < 20; pass += 1) await vi.advanceTimersByTimeAsync(0);
};

// Node counts of a lot when both nodes answered.
const counted = (presigned: number) => ({ presigned, nodes: 2, answered: 2, silent: [] });

describe('the presignature round of My listings', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('navigator', {});
    Object.assign(node, { statusReads: 0, offline: false, pending: [], uploads: [], gate: Promise.resolve(),
      readGate: Promise.resolve() });
    cachedAnswers.clear();
    Object.assign(wallet, { ownerPk: 'seller', queueReads: [] });
    unavailable = 0;
  });
  afterEach(() => {
    runner.unmount();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reads each node once a round, and once more after the upload ends, however many listings are queued (L-A)',
    async () => {
      node.pending = [1, 2, 3, 4, 5].map(listing);
      presignRound();
      await settle();
      expect(node.uploads).toHaveLength(5);
      expect(node.uploads.every((upload) => upload.startsWith('https://b.test:'))).toBe(true);
      expect(node.statusReads).toBe(2);
      await vi.advanceTimersByTimeAsync(PRESIGN_REREAD_DELAY_MS);
      await settle();
      expect(node.statusReads).toBe(2 + 2);
      expect(presignRound().presignNodesById[`${listing(1).revealTxid}:0`]).toEqual(counted(2));
      // The next minute: one more round reads each node once; every node now holds every lot, so nothing is uploaded
      // and nothing read again.
      await vi.advanceTimersByTimeAsync(60_000);
      await settle();
      expect(node.statusReads).toBe(4 + 2);
      expect(node.uploads).toHaveLength(5);
    });

  it('reads the counts again once the node cache has expired, so an upload shows as listed on every node', async () => {
    node.pending = [listing(1)];
    presignRound();
    await settle();
    expect(node.uploads).toEqual([`https://b.test:${listing(1).revealTxid.slice(-1)}`]);
    expect(presignRound().presignNodesById[`${listing(1).revealTxid}:0`]).toEqual(counted(1));
    await vi.advanceTimersByTimeAsync(PRESIGN_REREAD_DELAY_MS);
    await settle();
    expect(presignRound().presignNodesById[`${listing(1).revealTxid}:0`]).toEqual(counted(2));
  });

  it('leaves no re-read behind when My listings closes before it (Fable eighth review L-3)', async () => {
    node.pending = [listing(1)];
    presignRound();
    await settle();
    expect(node.statusReads).toBe(2);
    runner.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not report an unavailable upload for a wallet with nothing queued while no node answers (L-B)',
    async () => {
      node.offline = true;
      presignRound();
      await settle();
      await vi.advanceTimersByTimeAsync(3 * 60_000);
      await settle();
      expect(node.statusReads).toBe(4 * 2);
      expect(unavailable).toBe(0);
    });

  it('reports it once a round while presignatures wait in the queue and no node answers', async () => {
    node.offline = true;
    node.pending = [listing(1)];
    presignRound();
    await settle();
    await vi.advanceTimersByTimeAsync(60_000);
    await settle();
    expect(unavailable).toBe(2);
  });

  it('says a retry during an upload is uploading, then counts what the next one uploads (L-C)', async () => {
    let release = () => {};
    node.gate = new Promise<void>((resolve) => { release = resolve; });
    node.pending = [listing(1)];
    const round = presignRound();
    await settle();
    await expect(round.retry()).resolves.toBe('uploading');
    release();
    await settle();
    await expect(round.retry()).resolves.toBe(1);
  });

  it('gives a retry during a round that round, so the nodes are read once (L-i)', async () => {
    let release = () => {};
    node.readGate = new Promise<void>((resolve) => { release = resolve; });
    node.pending = [listing(1)];
    const round = presignRound();
    await settle();
    expect(node.statusReads).toBe(2);
    const retried = round.retry();
    await settle();
    expect(node.statusReads).toBe(2);
    release();
    await expect(retried).resolves.toBe(1);
    expect(node.uploads).toHaveLength(1);
  });

  it('starts over for another wallet account, reading its own queue (L-ii)', async () => {
    presignRound();
    await settle();
    wallet.ownerPk = 'other seller';
    presignRound();
    await settle();
    // Each round reads the queue twice (the hook, then the upload): the owners matter, not the count.
    expect(wallet.queueReads.at(-1)).toBe('other seller');
    expect(new Set(wallet.queueReads)).toEqual(new Set(['seller', 'other seller']));
  });
});
