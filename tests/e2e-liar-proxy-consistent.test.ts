import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { lotsDigest, nextScanAcc, scanAccSeed } from 'zerosats-validator/wallet-browser';
import { startLiarProxy, type NodeAnswer } from '../scripts/e2e-liar-proxy.mjs';

// The scan v2 lies (consistent scanAcc and lotsDigest, scan-commitment answers, state proofs) against a small fake
// node whose hashes come from the linked validator, so "consistent" here means what the website will recompute.
const UPSTREAM_PORT = 47290;
const PROXY_PORT = 47292;
const CONTROL_PORT = 47293;
const PROXY = `http://127.0.0.1:${PROXY_PORT}`;

function block(height: number, records: Partial<NodeAnswer> = {}): NodeAnswer {
  return { height, hash: height.toString(16).padStart(64, '0'), stateRoot: 'cd'.repeat(32), firstLeafIndex: 0,
    leafCount: 0, leaves: [], noteRoot: '0', payloads: [], newCommitments: [], refunds: [], nullifiers: [], mints: [],
    claims: [], payloadDecodeFailureCount: 0, frontier: [], previousNoteRoot: '0', ...records };
}

const MINT = { txid: '01'.repeat(32), buyerPk: '9', shares: '1', entitlementIds: ['e1'] };
const BLOCKS = [block(5), block(6, { nullifiers: ['555'] }), block(7, { nullifiers: ['556'], mints: [MINT] }), block(8)];
let acc = scanAccSeed('regtest');
for (const entry of BLOCKS) {
  acc = nextScanAcc(acc, entry);
  entry.scanAcc = acc;
}
const LOT = { listingTxid: 'aa'.repeat(32), unitPriceSats: 10, priceSats: '1000', valueAtomic: '100', status: 'open',
  listedHeight: 6, assignedStakeTxid: null, nodePayoutScriptHex: null };
const LOTS = [0, 1, 2].map((lotIndex) => ({ ...LOT, lotIndex }));
const LOTS_VIEW = { height: 18, blockHash: 'ee'.repeat(32), lotsDigestVersion: 1, total: 3, offset: 0, lots: LOTS,
  lotsDigest: lotsDigest({ network: 'regtest', height: 18, blockHash: 'ee'.repeat(32), lots: LOTS }) };
let proofHeight = 100;

function answerFor(url: URL): NodeAnswer | null {
  if (url.pathname === '/status') return { network: 'regtest', height: 8 };
  if (url.pathname === '/notes/scan') {
    const from = Number(url.searchParams.get('fromHeight'));
    const limit = Number(url.searchParams.get('limit'));
    return { height: 8, fromHeight: from, nextHeight: null, scanAccVersion: 1,
      blocks: BLOCKS.filter((entry) => entry.height >= from).slice(0, limit) };
  }
  const commitment = /^\/notes\/scan-commitment\/(\d+)$/.exec(url.pathname);
  if (commitment) {
    const found = BLOCKS.find((entry) => entry.height === Number(commitment[1]));
    return found ? { version: 1, height: found.height, hash: found.hash, stateRoot: found.stateRoot,
      noteRoot: found.noteRoot, scanAcc: found.scanAcc } : null;
  }
  if (url.pathname === '/market/lots') return LOTS_VIEW;
  if (url.pathname === '/state-proof' || url.pathname.startsWith('/buy-proof/')) {
    return { height: proofHeight, items: [{ group: 'lots', siblings: ['aaaa'] }] };
  }
  return null;
}

let upstream: Server;
let proxyServers: { proxyServer: Server; controlServer: Server };

beforeAll(async () => {
  upstream = createServer((request, response) => {
    const view = answerFor(new URL(request.url ?? '/', 'http://127.0.0.1'));
    response.writeHead(view ? 200 : 404, { 'content-type': 'application/json' });
    response.end(JSON.stringify(view ?? { error: 'NOT_FOUND' }));
  });
  await new Promise<void>((resolveListen) => upstream.listen(UPSTREAM_PORT, '127.0.0.1', resolveListen));
  proxyServers = await startLiarProxy({ listenPort: PROXY_PORT, upstream: `http://127.0.0.1:${UPSTREAM_PORT}`,
    controlPort: CONTROL_PORT });
});

afterAll(() => {
  for (const server of [upstream, proxyServers.proxyServer, proxyServers.controlServer]) server.close();
});

async function setMode(options: Record<string, unknown>): Promise<Response> {
  return fetch(`http://127.0.0.1:${CONTROL_PORT}/mode`, { method: 'POST', body: JSON.stringify(options) });
}

async function read(path: string): Promise<{ status: number; view: NodeAnswer }> {
  const answer = await fetch(`${PROXY}${path}`);
  return { status: answer.status, view: (await answer.json()) as NodeAnswer };
}

function chainOver(blocks: NodeAnswer[]): string[] {
  let value = scanAccSeed('regtest');
  return blocks.map((entry) => (value = nextScanAcc(value, entry)));
}

describe('consistent lies (scan v2)', () => {
  beforeEach(async () => {
    await fetch(`http://127.0.0.1:${CONTROL_PORT}/reset`, { method: 'POST' });
  });

  it('drops every nullifier and serves the scanAcc of the changed records, on any page and on scan-commitment', async () => {
    expect((await setMode({ mode: 'scan-drop-nullifier', consistent: true })).ok).toBe(true);
    const { view } = await read('/notes/scan?fromHeight=0&limit=144');
    expect(view.blocks.map((entry: NodeAnswer) => entry.nullifiers)).toEqual([[], [], [], []]);
    const lied = chainOver(view.blocks);
    expect(view.blocks.map((entry: NodeAnswer) => entry.scanAcc)).toEqual(lied);
    expect(lied[0]).toBe(BLOCKS[0].scanAcc);
    expect(lied[3]).not.toBe(BLOCKS[3].scanAcc);
    expect((await read('/notes/scan?fromHeight=7&limit=144')).view.blocks.map((entry: NodeAnswer) => entry.scanAcc))
      .toEqual(lied.slice(2));
    const commitment = (await read('/notes/scan-commitment/8')).view;
    expect([commitment.scanAcc, commitment.hash]).toEqual([lied[3], BLOCKS[3].hash]);
  });

  it('skips the blocks that only hold records, and its chain leaves them out', async () => {
    await setMode({ mode: 'scan-skip-block', consistent: true });
    const { view } = await read('/notes/scan?fromHeight=0&limit=144');
    expect(view.blocks.map((entry: NodeAnswer) => entry.height)).toEqual([5, 8]);
    expect(view.blocks.map((entry: NodeAnswer) => entry.scanAcc)).toEqual(chainOver(view.blocks));
    expect((await read('/notes/scan-commitment/7')).view.scanAcc).toBe(BLOCKS[0].scanAcc);
  });

  it('without the switch, the honest scanAcc stays on the changed records', async () => {
    await setMode({ mode: 'scan-drop-nullifier' });
    const { view } = await read('/notes/scan?fromHeight=0&limit=144');
    expect(view.blocks.map((entry: NodeAnswer) => entry.scanAcc)).toEqual(BLOCKS.map((entry) => entry.scanAcc));
    expect((await read('/notes/scan-commitment/8')).view.scanAcc).toBe(BLOCKS[3].scanAcc);
  });

  it('leaves a lot out at the honest height, with the lotsDigest of the shorter list', async () => {
    await setMode({ mode: 'lots-omit', consistent: true });
    const { view } = await read('/market/lots?limit=100');
    expect([view.height, view.total, view.lots.length]).toEqual([18, 2, 2]);
    expect(view.lotsDigest).toBe(lotsDigest({ network: 'regtest', height: 18, blockHash: 'ee'.repeat(32),
      lots: LOTS.slice(1) }));
  });

  it('reports a view ten blocks back with that block\'s hash and the matching lotsDigest', async () => {
    await setMode({ mode: 'lots-low-height', consistent: true });
    const { view } = await read('/market/lots?limit=100');
    expect([view.height, view.blockHash]).toEqual([8, BLOCKS[3].hash]);
    expect(view.lotsDigest).toBe(lotsDigest({ network: 'regtest', height: 8, blockHash: BLOCKS[3].hash, lots: LOTS }));
  });

  it('refuses a consistent lie that changes records by page (scan-leaf) and replay outside state-proof-stale', async () => {
    expect((await setMode({ mode: 'scan-leaf', consistent: true })).status).toBe(502);
    expect((await setMode({ mode: 'lots-price', replay: true })).status).toBe(502);
  });
});

describe('a node that never answers', () => {
  it('holds every request open until the mode changes, then drops the connections', async () => {
    await setMode({ mode: 'hang' });
    await expect(fetch(`${PROXY}/status`, { signal: AbortSignal.timeout(300) })).rejects.toThrow();
    const held = fetch(`${PROXY}/notes/scan?fromHeight=0&limit=1`);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    const state = await (await fetch(`http://127.0.0.1:${CONTROL_PORT}/state`)).json();
    expect([state.mode, state.hanging, state.rewritten['/status'], state.requested['/notes/scan']])
      .toEqual(['hang', 1, 1, 1]);
    await fetch(`http://127.0.0.1:${CONTROL_PORT}/reset`, { method: 'POST' });
    await expect(held).rejects.toThrow();
    expect((await read('/status')).status).toBe(200);
  });
});

describe('scan-commitment answers and state proofs', () => {
  it('answers 404 for scan-commitment, or drops scanAcc keeping the version, or names version 2', async () => {
    await setMode({ mode: 'commitment-404' });
    expect((await read('/notes/scan-commitment/8')).status).toBe(404);
    expect((await read('/notes/scan?fromHeight=0&limit=1')).view.blocks[0].scanAcc).toBe(BLOCKS[0].scanAcc);
    await setMode({ mode: 'scan-acc-missing' });
    const missing = (await read('/notes/scan?fromHeight=0&limit=144')).view;
    expect([missing.scanAccVersion, missing.blocks.some((entry: NodeAnswer) => 'scanAcc' in entry)]).toEqual([1, false]);
    await setMode({ mode: 'scan-acc-version' });
    expect((await read('/notes/scan?fromHeight=0&limit=1')).view.scanAccVersion).toBe(2);
    expect((await read('/notes/scan-commitment/8')).view.version).toBe(2);
  });

  // The website reads its state proofs from /buy-proof (it never asks /state-proof), so both lies are told there.
  it('changes a /buy-proof sibling, and plays back a recorded proof after the node moved on', async () => {
    const lot = (index: number) => `/buy-proof/${'a'.repeat(64)}/${index}?payerScript=00`;
    await setMode({ mode: 'state-proof-sibling' });
    expect((await read(lot(0))).view.items[0].siblings).toEqual(['aa0a']);
    expect((await read('/state-proof?item=nullifiers:%22555%22')).view.items[0].siblings).toEqual(['aaaa']);
    await setMode({ mode: 'state-proof-stale' });
    expect((await read(lot(0))).view.height).toBe(100);
    proofHeight = 103;
    const state = await (await setMode({ mode: 'state-proof-stale', replay: true })).json();
    expect([state.replaying, state.recorded]).toEqual([true, 1]);
    expect((await read(lot(0))).view.height).toBe(100);
    expect((await read(lot(1))).view.height).toBe(100);
    expect((await read('/state-proof?item=nullifiers:%22555%22')).view.height).toBe(103);
  });
});
