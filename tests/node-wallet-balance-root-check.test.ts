import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeApiClient } from '../src/api/node-client';
import { noteTreeRoot } from './helpers/note-tree-root';
import { committedBlock } from './helpers/committed-scan-blocks';
import { testKeyWallet } from './helpers/test-key-wallet';

// The balance scan runs for real here (scanNodeWallet, the cursor kept or not): only the wallet and the node list
// are given. Fable reviews 2026-11-29: the cursor was written before the other node's root was asked for (H1); a
// lagging node confirmed blocks it never compared (M-A); a cursor no other node confirmed was continued from another
// node, and a contradicted wallet was cleared when no other node was left (M-B).
const state = vi.hoisted(() => ({
  wallet: null as null | Record<string, string>,
  agreeing: null as null | { nodes: unknown[]; fastestFirst: unknown[]; writesPaused: boolean; answeredCount: number },
  forgotten: 0,
  // Whether the build is configured with two or more nodes (second-node-rule.ts).
  twoNodeBuild: false,
}));
vi.mock('../src/wallet/second-node-rule', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/second-node-rule')>(),
  secondNodeRequired: () => state.twoNodeBuild,
}));
vi.mock('../src/wallet/key-derivation', () => ({ getActiveDerivedWallet: () => state.wallet }));
vi.mock('../src/api/node-data-source', () => ({ getAgreeingNodesForWallet: async () => state.agreeing }));
vi.mock('../src/wallet/local-listings', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/wallet/local-listings')>();
  return { ...original, forgetRejectedLocalListings: async (...args: Parameters<
    typeof original.forgetRejectedLocalListings>) => {
    state.forgotten += 1;
    return original.forgetRejectedLocalListings(...args);
  } };
});

const { forgetNodeWalletScan, readNodeWalletBalance, readNodeWalletSpendState, SPEND_RESCAN } =
  await import('../src/api/node-wallet-balance');
const { CURSOR_STORAGE_PREFIX, readCursor } = await import('../src/wallet/scan-cursor');
const { walletStorageKey } = await import('../src/wallet/view-key-indexes');
const { scanAccOverBlocks, scanAccSeed } = await import('zerosats-validator/scan-digests');

const TIP = 2;
let emptyRoot = '';
let oneLeafRoot = '';
beforeAll(async () => {
  emptyRoot = await noteTreeRoot([]);
  oneLeafRoot = await noteTreeRoot(['7']);
});

const hashOf = (height: number) => height.toString(16).padStart(64, '0');
// A block committed to by its stateRoot (scan v2 item 9); `noteRoot`, when given, is a root its leaves do not have.
function block(height: number, noteRoot?: string, hash = hashOf(height), leafAt?: number) {
  return committedBlock({ height, hash, leavesBefore: leafAt !== undefined && height > leafAt ? ['7'] : [],
    leaves: height === leafAt ? ['7'] : [], ...(noteRoot === undefined ? {} : { noteRoot }) });
}

type NodeBehaviour = {
  tip: number; root?: (height: number) => string; hash?: (height: number) => string; offline?: boolean;
  gate?: Promise<void>;
  // M13: answers every request with this HTTP status, or with a page that does not pass the checks.
  status?: number; malformed?: boolean;
  // The height of the one leaf this node serves (none if unset).
  leafAt?: number;
  // Fields this node sets on the block it serves at a height (seventeenth review N-1: a record of the wrong shape).
  extra?: (height: number) => Record<string, unknown>;
  // Scan v2: the scanAcc this node serves on each block of a page (none if unset), and the one its scan commitment
  // gives (worked out from its blocks if unset).
  scanAcc?: (height: number) => string;
  commitmentScanAcc?: (height: number) => string;
};
// A node serving blocks 0..tip in one /notes/scan page, and the scan commitment of each (scan v2). `pagesFrom` lists
// the fromHeight of its full pages, `single` counts its commitment reads (the root check).
function fakeNode(url: string, behaviour: NodeBehaviour) {
  const requests = { pagesFrom: [] as number[], single: 0 };
  const blockAt = async (height: number) => {
    const served = { ...await block(height, behaviour.root?.(height), behaviour.hash?.(height), behaviour.leafAt),
      ...behaviour.extra?.(height) };
    return behaviour.scanAcc ? { ...served, scanAcc: behaviour.scanAcc(height) } : served;
  };
  const client = new NodeApiClient(url, { retryDelaysMs: [], fetcher: async (input) => {
    const url = new URL(String(input));
    const query = url.searchParams;
    const fromHeight = Number(query.get('fromHeight'));
    const commitmentAt = /^\/notes\/scan-commitment\/(\d+)$/.exec(url.pathname);
    if (commitmentAt) requests.single += 1;
    else requests.pagesFrom.push(fromHeight);
    if (behaviour.gate) await behaviour.gate;
    if (behaviour.offline) throw new TypeError('Failed to fetch');
    if (behaviour.status) {
      return new Response(JSON.stringify({ error: { code: 'INTERNAL', message: 'failed' } }),
        { status: behaviour.status });
    }
    if (behaviour.malformed) return new Response(JSON.stringify({ height: behaviour.tip, blocks: 'x' }), { status: 200 });
    if (commitmentAt) {
      const height = Number(commitmentAt[1]);
      if (height > behaviour.tip) {
        return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'none' } }), { status: 404 });
      }
      const upTo = await Promise.all(Array.from({ length: height + 1 }, (_value, index) => blockAt(index)));
      const { hash, stateRoot, noteRoot } = upTo[height];
      const scanAcc = behaviour.commitmentScanAcc?.(height) ?? scanAccOverBlocks(scanAccSeed('regtest'), upTo);
      return new Response(JSON.stringify({ version: 1, height, hash, stateRoot, noteRoot, scanAcc }), { status: 200 });
    }
    const blocks = [];
    for (let height = fromHeight; height <= behaviour.tip; height += 1) blocks.push(await blockAt(height));
    return new Response(JSON.stringify({ height: behaviour.tip, fromHeight, nextHeight: null, blocks,
      ...(behaviour.scanAcc ? { scanAccVersion: 1 } : {}) }), { status: 200 });
  } });
  return { node: { url, client, height: behaviour.tip }, requests, behaviour };
}

// A fresh wallet for each test: the scan state (cursor, last scan, a contradiction) is kept per wallet.
let walletCount = 60;
async function connect() {
  walletCount += 1;
  const keys = await testKeyWallet(walletCount);
  state.wallet = { ...keys, address: `tzsat1test${walletCount}` };
  return keys.ownerPk;
}
const cursorOf = async (ownerPk: string) =>
  readCursor(await walletStorageKey(CURSOR_STORAGE_PREFIX, 'regtest', { ownerPk }));
function agree(...nodes: Array<{ node: unknown }>) {
  state.agreeing = { nodes: nodes.map((entry) => entry.node), fastestFirst: nodes.map((entry) => entry.node),
    writesPaused: false, answeredCount: nodes.length };
}
// Past the wait between two full scans of a contradicted wallet (30 s after the first contradiction, then doubling).
const pastRetryWait = (ms: number) => vi.setSystemTime(Date.now() + ms);

describe('the root a balance scan reached', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    forgetNodeWalletScan();
  });
  afterEach(() => vi.useRealTimers());

  it('is kept with the cursor only once the other node confirms it; a different root drops the cursor', async () => {
    const owner = await connect();
    const scanned = fakeNode('https://a.test', { tip: TIP });
    const other = fakeNode('https://b.test', { tip: TIP, root: () => '99' });
    agree(scanned, other);
    const forgottenBefore = state.forgotten;
    await expect(readNodeWalletBalance()).rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
    expect((await cursorOf(owner)).nextHeight).toBe(0);
    expect(state.forgotten).toBe(forgottenBefore);
    // Within the wait no full scan is tried again (L-4).
    const pages = scanned.requests.pagesFrom.length;
    await expect(readNodeWalletBalance()).rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
    expect(scanned.requests.pagesFrom.length).toBe(pages);
    // Read again past the wait, nothing new, the other node now silent: still no balance and no cursor.
    pastRetryWait(31_000);
    other.behaviour.offline = true;
    await expect(readNodeWalletBalance()).rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
    expect((await cursorOf(owner)).nextHeight).toBe(0);
    // Once both report the same root for the same block, the balance and the cursor are back.
    pastRetryWait(61_000);
    other.behaviour.offline = false;
    other.behaviour.root = undefined;
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: false });
    expect(await cursorOf(owner)).toMatchObject({ nextHeight: TIP + 1, source: 'https://a.test', rootConfirmed: true });
    expect(state.forgotten).toBe(forgottenBefore + 1);
  });

  it('waits 30 s more after a try no other node could confirm, and doubles only on a new contradiction (L-a)',
    async () => {
      await connect();
      const scanned = fakeNode('https://backoff.test', { tip: TIP });
      const other = fakeNode('https://backoff-other.test', { tip: TIP, root: () => '99' });
      agree(scanned, other);
      const triesSoFar = () => scanned.requests.pagesFrom.length;
      const tryAfter = async (ms: number) => {
        const before = triesSoFar();
        pastRetryWait(ms);
        await expect(readNodeWalletBalance()).rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
        return triesSoFar() > before;
      };
      await expect(readNodeWalletBalance()).rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
      // The other node silent: each try only unchecked, so the wait stays 30 s.
      other.behaviour.offline = true;
      expect(await tryAfter(31_000)).toBe(true);
      expect(await tryAfter(31_000)).toBe(true);
      // Contradicted again: 60 s, then 120 s, and no longer than 2 minutes after that.
      other.behaviour.offline = false;
      expect(await tryAfter(31_000)).toBe(true);
      expect(await tryAfter(59_000)).toBe(false);
      expect(await tryAfter(2_000)).toBe(true);
      expect(await tryAfter(119_000)).toBe(false);
      expect(await tryAfter(2_000)).toBe(true);
      expect(await tryAfter(121_000)).toBe(true);
    });

  // Seventeenth review M-3: a block behind is not shown as one node's balance, but the forged top block is still not
  // confirmed (M-A); two blocks behind is unchecked.
  it('does not confirm a forged top block the other node lags behind (M-A)', async () => {
    const owner = await connect();
    const forged = fakeNode('https://forging.test', { tip: TIP,
      hash: (height) => (height === TIP ? 'ff'.repeat(32) : hashOf(height)) });
    const lagging = fakeNode('https://lagging.test', { tip: TIP - 1 });
    agree(forged, lagging);
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: false });
    expect(lagging.requests.single).toBe(1);
    expect(await cursorOf(owner)).toMatchObject({ nextHeight: TIP + 1, rootConfirmed: false });
    await connect();
    agree(forged, fakeNode('https://lagging2.test', { tip: TIP - 2 }));
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: true });
  });

  // Nineteenth review M-A: a source that keeps one invented block above the other node would otherwise show its balance
  // unmarked for good. The second scan in a row that ends 'behind', or 30 s of it, marks it as one node's.
  it('marks a balance one node\'s once the other node stays a block behind', async () => {
    await connect();
    const forged = fakeNode('https://forging-2.test', { tip: TIP,
      hash: (height) => (height === TIP ? 'ee'.repeat(32) : hashOf(height)) });
    const lagging = fakeNode('https://lagging-3.test', { tip: TIP - 1 });
    agree(forged, lagging);
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: false });
    forgetNodeWalletScan();
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: true });
    // The other node catches up: confirmed, and the count starts over.
    lagging.behaviour.tip = TIP;
    lagging.node.height = TIP;
    lagging.behaviour.hash = (height) => (height === TIP ? 'ee'.repeat(32) : hashOf(height));
    forgetNodeWalletScan();
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: false });
    // Behind again, for another wallet: unmarked at first, marked on a later scan (here 31 s on).
    await connect();
    agree(forged, fakeNode('https://lagging-4.test', { tip: TIP - 1 }));
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: false });
    pastRetryWait(31_000);
    forgetNodeWalletScan();
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: true });
  });

  // Seventeenth review M-3: a spend reads a scan the other node could not confirm once more, a moment later.
  it('scans once more before a spend when the other node was a block behind, and then confirms', async () => {
    state.twoNodeBuild = true;
    SPEND_RESCAN.waitMs = 1;
    try {
      const owner = await connect();
      const scanned = fakeNode('https://ahead3.test', { tip: TIP });
      const catchingUp = fakeNode('https://catching-up.test', { tip: TIP - 1 });
      agree(scanned, catchingUp);
      await readNodeWalletBalance();
      expect(await cursorOf(owner)).toMatchObject({ rootConfirmed: false });
      // The block reaches the other node: the spend's second read is confirmed.
      catchingUp.behaviour.tip = TIP;
      catchingUp.node.height = TIP;
      const { cursor } = await readNodeWalletSpendState();
      expect(cursor).toMatchObject({ nextHeight: TIP + 1, rootConfirmed: true });
      expect(catchingUp.requests.single).toBe(2);
    } finally {
      state.twoNodeBuild = false;
      SPEND_RESCAN.waitMs = 5_000;
    }
  });

  it('goes the whole balance path when the other node lags past the cursor\'s 32 blocks', async () => {
    const owner = await connect();
    const far = fakeNode('https://far.test', { tip: 2 });
    agree(fakeNode('https://ahead.test', { tip: 40 }), far);
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ availableAtomic: 0n, scanRootUnchecked: true });
    expect(far.requests.single).toBe(0);
    expect(await cursorOf(owner)).toMatchObject({ nextHeight: 41, rootConfirmed: false });
  });

  it('is marked unchecked, not confirmed, when the other node does not answer', async () => {
    const owner = await connect();
    agree(fakeNode('https://a3.test', { tip: TIP }), fakeNode('https://silent.test', { tip: TIP, offline: true }));
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: true });
    expect((await cursorOf(owner)).nextHeight).toBe(TIP + 1);
  });

  it('is scanned again from scratch on another node when its unchecked source leaves the agreeing nodes (M-B)',
    async () => {
      await connect();
      const first = fakeNode('https://unchecked-source.test', { tip: 40 });
      const second = fakeNode('https://second.test', { tip: 40, offline: true });
      agree(first, second);
      await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: true });
      second.behaviour.offline = false;
      agree(second);
      forgetNodeWalletScan();
      await readNodeWalletBalance();
      expect(second.requests.pagesFrom).toEqual([0]);
    });

  it('is continued on another node when its confirmed source leaves the agreeing nodes', async () => {
    await connect();
    const first = fakeNode('https://confirmed-source.test', { tip: 40 });
    const second = fakeNode('https://second2.test', { tip: 40 });
    agree(first, second);
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: false });
    agree(second);
    forgetNodeWalletScan();
    await readNodeWalletBalance();
    expect(second.requests.pagesFrom).toEqual([41 - 32]);
  });

  it('stays withheld for a contradicted wallet when no other node is left to ask (M-B)', async () => {
    await connect();
    const scanned = fakeNode('https://alone.test', { tip: TIP });
    agree(scanned, fakeNode('https://liar.test', { tip: TIP, root: () => '99' }));
    await expect(readNodeWalletBalance()).rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
    pastRetryWait(31_000);
    agree(scanned);
    await expect(readNodeWalletBalance()).rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
  });

  it('is scanned once more from scratch when every node rejects a cursor no other node confirmed (L-c)', async () => {
    const owner = await connect();
    const alone = fakeNode('https://alone-leaf.test', { tip: 40, leafAt: 1 });
    agree(alone);
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ availableAtomic: 0n });
    expect(await cursorOf(owner)).toMatchObject({ nextHeight: 41, rootConfirmed: false });
    // That node's leaf is gone, and the other node never had it: from the cursor's tree no block adds up.
    alone.behaviour.tip = 45;
    alone.behaviour.leafAt = undefined;
    alone.node.height = 45;
    const other = fakeNode('https://no-leaf.test', { tip: 45 });
    agree(alone, other);
    forgetNodeWalletScan();
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: false });
    // Fable review 13, M-1: the other node does not continue the cursor only `alone` served; it scans from scratch.
    expect(alone.requests.pagesFrom).toEqual([0, 41 - 32]);
    expect(other.requests.pagesFrom).toEqual([0]);
    expect(await cursorOf(owner)).toMatchObject({ nextHeight: 46, rootConfirmed: true, source: 'https://no-leaf.test' });
  });

  it('is not cleared when every node rejects a cursor another node confirmed', async () => {
    const owner = await connect();
    const first = fakeNode('https://confirmed-leaf.test', { tip: 40, leafAt: 1 });
    const second = fakeNode('https://confirmed-leaf2.test', { tip: 40, leafAt: 1 });
    agree(first, second);
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: false });
    for (const node of [first, second]) {
      node.behaviour.tip = 45;
      node.behaviour.leafAt = undefined;
    }
    forgetNodeWalletScan();
    await expect(readNodeWalletBalance()).rejects.toMatchObject({ code: 'NOTE_TREE_ROOT_MISMATCH' });
    expect(first.requests.pagesFrom).toEqual([0, 41 - 32]);
    expect(await cursorOf(owner)).toMatchObject({ nextHeight: 41, rootConfirmed: true });
  });

  it('keeps being scanned from the node the cursor came from while that node agrees', async () => {
    await connect();
    const first = fakeNode('https://first.test', { tip: TIP });
    const second = fakeNode('https://second3.test', { tip: TIP });
    agree(first, second);
    await readNodeWalletBalance();
    agree(second, first);
    forgetNodeWalletScan();
    await readNodeWalletBalance();
    expect(first.requests.pagesFrom.length).toBe(2);
    expect(second.requests.pagesFrom).toEqual([]);
  });

  it('belongs to the wallet that was scanned, even when another wallet connects meanwhile', async () => {
    const scannedOwner = await connect();
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    agree(fakeNode('https://gated.test', { tip: TIP, gate }), fakeNode('https://b5.test', { tip: TIP }));
    const spendState = readNodeWalletSpendState();
    const otherOwner = await connect();
    release();
    expect((await spendState).cursor.nextHeight).toBe(TIP + 1);
    expect((await cursorOf(scannedOwner)).nextHeight).toBe(TIP + 1);
    expect((await cursorOf(otherOwner)).nextHeight).toBe(0);
  });

  // M13 (liar-node drill): the first node failing during the scan let the balance read fail.
  it('scans the next agreeing node once when the first answers 5xx or a page that fails the checks', async () => {
    for (const failing of [{ status: 503 }, { malformed: true }]) {
      const owner = await connect();
      forgetNodeWalletScan();
      const broken = fakeNode(`https://broken-${walletCount}.test`, { tip: TIP, ...failing });
      const working = fakeNode(`https://working-${walletCount}.test`, { tip: TIP });
      agree(broken, working);
      await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: true });
      expect(await cursorOf(owner)).toMatchObject({ nextHeight: TIP + 1, source: working.node.url });
      // Its page from height 0 only (the client asks a first contact twice); nothing after it.
      expect(new Set(broken.requests.pagesFrom)).toEqual(new Set([0]));
    }
  });

  // Seventeenth review N-1: a mint record with a fractional number passed the page checks and threw a TypeError with
  // no code in the scanner; the read failed instead of scanning the other node.
  it('scans the next node when the first one\'s records throw in the scanner', async () => {
    const owner = await connect();
    forgetNodeWalletScan();
    const liar = fakeNode('https://shape-liar.test', { tip: TIP,
      extra: (height) => (height === 1 ? { mints: [{ shares: 1.5 }] } : {}) });
    const working = fakeNode('https://shape-working.test', { tip: TIP });
    agree(liar, working);
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ availableAtomic: 0n });
    expect(await cursorOf(owner)).toMatchObject({ nextHeight: TIP + 1, source: working.node.url });
  });

  it('moves on only once: with two failing nodes the read fails with the second one\'s error', async () => {
    const owner = await connect();
    forgetNodeWalletScan();
    const first = fakeNode('https://failing-1.test', { tip: TIP, status: 503 });
    const second = fakeNode('https://failing-2.test', { tip: TIP, malformed: true });
    const third = fakeNode('https://unasked.test', { tip: TIP });
    agree(first, second, third);
    await expect(readNodeWalletBalance()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    expect(third.requests.pagesFrom).toEqual([]);
    expect((await cursorOf(owner)).nextHeight).toBe(0);
  });
});

// Scan v2, item 3: the cursor keeps the scan accumulator of the blocks it replayed.
describe('the scanAcc a balance scan keeps', () => {
  const scanAccOf = async (blocks: unknown[]) => {
    const { scanAccOverBlocks, scanAccSeed } = await import('zerosats-validator/scan-digests');
    return scanAccOverBlocks(scanAccSeed('regtest'), blocks as Record<string, unknown>[]);
  };
  beforeEach(() => forgetNodeWalletScan());

  it('scans the next node when one serves a scanAcc that does not match its blocks', async () => {
    const owner = await connect();
    const wrongPages = fakeNode('https://scan-acc-wrong.test', { tip: TIP, scanAcc: () => 'ee'.repeat(32) });
    const honest = fakeNode('https://scan-acc-right.test', { tip: TIP });
    agree(wrongPages, honest);
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: false });
    expect(await cursorOf(owner)).toMatchObject({ source: 'https://scan-acc-right.test', rootConfirmed: true,
      scanAcc: await scanAccOf(await Promise.all([0, 1, 2].map((height) => block(height)))) });
  });

  // DESIGN-SCAN-V2 section 5, cases 1-5: what the noteRoot does not cover (a hidden nullifier or mint, a changed
  // record) changes the scanAcc another node commits to, and the balance is withheld.
  it('withholds the balance when another node commits to another scanAcc for the same block and root', async () => {
    const owner = await connect();
    const scanned = fakeNode('https://scan-acc-a.test', { tip: TIP });
    const other = fakeNode('https://scan-acc-b.test', { tip: TIP, commitmentScanAcc: () => 'dd'.repeat(32) });
    agree(scanned, other);
    await expect(readNodeWalletBalance()).rejects.toMatchObject({ code: 'NOTE_ROOT_NOT_AGREED' });
    expect((await cursorOf(owner)).nextHeight).toBe(0);
  });

  it('leaves the balance unchecked when the other node has no scan commitment there', async () => {
    const owner = await connect();
    const scanned = fakeNode('https://commit-a.test', { tip: TIP });
    const other = fakeNode('https://commit-b.test', { tip: TIP, status: 404 });
    agree(scanned, other);
    await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: true });
    expect(await cursorOf(owner)).toMatchObject({ rootConfirmed: false });
  });

  // DESIGN-SCAN-V2 section 5, case 10: after a reorg is rolled back, the rescan agrees with the node again.
  it('rolls back to the fork and continues to the value of the new branch', async () => {
    const owner = await connect();
    const first = fakeNode('https://reorg-a.test', { tip: TIP });
    const second = fakeNode('https://reorg-b.test', { tip: TIP });
    agree(first, second);
    await readNodeWalletBalance();
    const branch = (height: number) => (height >= 2 ? `ff${hashOf(height).slice(2)}` : hashOf(height));
    for (const node of [first, second]) Object.assign(node.behaviour, { tip: 3, hash: branch });
    for (const node of [first, second]) node.node.height = 3;
    forgetNodeWalletScan();
    await readNodeWalletBalance();
    const cursor = await cursorOf(owner);
    expect(cursor.nextHeight).toBe(4);
    expect(cursor.scanAcc).toBe(await scanAccOf(await Promise.all([0, 1, 2, 3].map((height) => block(height,
      undefined, branch(height))))));
  });

  // Fable review 13, M-1 (the CTO's case): node A wrote a cursor no other node confirmed, then failed with a 5xx.
  it('lets another node scan from scratch rather than continue an unconfirmed cursor, which stays unconfirmed',
    async () => {
      const owner = await connect();
      const first = fakeNode('https://m1-a.test', { tip: 40 });
      const second = fakeNode('https://m1-b.test', { tip: 40, offline: true });
      agree(first, second);
      await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: true });
      expect(await cursorOf(owner)).toMatchObject({ source: 'https://m1-a.test', rootConfirmed: false });
      first.behaviour.status = 500;
      second.behaviour.offline = false;
      forgetNodeWalletScan();
      await expect(readNodeWalletBalance()).resolves.toMatchObject({ scanRootUnchecked: true });
      expect(second.requests.pagesFrom).toEqual([0]);
      expect(await cursorOf(owner)).toMatchObject({ source: 'https://m1-b.test', rootConfirmed: false,
        nextHeight: 41 });
    });
});
