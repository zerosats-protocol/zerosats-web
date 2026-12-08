import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_V2, ROOT_A, ROOT_B, freshFakeNodes, hold, nodeAnswers } from './helpers/two-node-fetch';

const nodes = vi.hoisted(() => ({ urls: ['http://node-1.test', 'http://node-2.test'] }));
vi.mock('../src/build-mode', () => ({ DATA_SOURCE: 'nodes', IS_DEMO_BUILD: false, NODE_URLS: nodes.urls }));

const v2 = (root: string | null) => nodeAnswers(root, { ruleVersion: 2, upgrade: CURRENT_V2 });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// Fable review 2026-11-25: the tests did not pin the client a transaction uses to the full check. A display read
// stops waiting for a slow node after 1 s; getNodeClient (the relay quote node, the mint stage check) must not.
describe('the node a transaction uses comes from the full check', () => {
  it('getNodeClient waits for the slow node and refuses when it is on another root', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    freshFakeNodes({ 'node-1.test': v2(ROOT_A), 'node-2.test': v2(ROOT_B) });
    const ds = await import('../src/api/node-data-source');
    // The answer checks load on first use; under fake timers they are loaded first (node-response-validation.ts).
    await import('../src/api/node-response-validation');
    const openNode2 = hold((host) => host === 'node-2.test');
    let settled = false;
    const client = ds.getNodeClient().finally(() => {
      settled = true;
    }).catch((error) => error);
    const display = ds.getAgreeingNodesForDisplay();
    await vi.advanceTimersByTimeAsync(3_000);
    expect((await display).nodes.map((node) => node.url)).toEqual(['http://node-1.test']);
    expect(settled).toBe(false);
    openNode2();
    await expect(client).resolves.toMatchObject({ code: 'NODE_DISAGREEMENT' });
  });

  // Fable review 13, L-3.
  it('getNodeClient fails with NODE_SYNCING when the other node has no root yet', async () => {
    freshFakeNodes({ 'node-1.test': v2(ROOT_A), 'node-2.test': v2(null) });
    const ds = await import('../src/api/node-data-source');
    await expect(ds.getNodeClient()).rejects.toMatchObject({ code: 'NODE_SYNCING' });
  });

  it('getNodeClient gives a node both agree with once the slow node answers on the same root', async () => {
    freshFakeNodes({ 'node-1.test': v2(ROOT_A), 'node-2.test': v2(ROOT_A) });
    const ds = await import('../src/api/node-data-source');
    const openNode2 = hold((host) => host === 'node-2.test');
    const client = ds.getNodeClient();
    setTimeout(openNode2, 50);
    await expect(client).resolves.toMatchObject({ url: expect.stringMatching(/^http:\/\/node-[12]\.test$/) });
    const full = await ds.getAgreeingNodesForWallet();
    expect(full.nodes).toHaveLength(2);
  });

  it('no wallet module, which builds, signs or relays transactions, reads through a display check', () => {
    const displayReads = /getAgreeingNodesForDisplay|readNodeView|getNodeMarketLotsForDisplay|getMarketLadder/;
    const offenders = readdirSync('src/wallet').filter((file) => /\.tsx?$/.test(file))
      .filter((file) => displayReads.test(readFileSync(`src/wallet/${file}`, 'utf8')));
    expect(offenders).toEqual([]);
    // The relay goes through the backend's nodes, which come from the full check.
    expect(readFileSync('src/wallet/node-tx-backend.ts', 'utf8')).toMatch(/await getAgreeingNodesForWallet\(\)/);
    expect(readFileSync('src/wallet/tx-backend.ts', 'utf8')).toMatch(/this\.options\.nodes\[0\]\.relayTransaction/);
  });
});
