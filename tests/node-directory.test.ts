import { describe, expect, it } from 'vitest';
import type { DigestsView, NodeEndpoint, StatusView } from '../src/api/node-client';
import {
  MAX_PROBED_NODES,
  listNodeDirectoryEntries,
  probeNodeDirectory,
  type NodeProbeClient,
} from '../src/api/node-directory';
import recordedStatus from './fixtures/node-api-regtest/status.json';

const rootA = 'a'.repeat(64);
const rootB = 'b'.repeat(64);

type FakeNode = { height?: number; root?: string | null; network?: string; offline?: boolean; digestFails?: boolean };

function fakeClient(node: FakeNode, digestHeights: number[]): NodeProbeClient {
  return {
    async status() {
      if (node.offline) throw new TypeError('network');
      return { ...recordedStatus, network: node.network ?? 'regtest', height: node.height ?? 10 } as StatusView;
    },
    async digests(height: number) {
      digestHeights.push(height);
      if (node.digestFails) throw new TypeError('network');
      return { height, localRoot: node.root ?? null, digests: [] } as DigestsView;
    },
  };
}

function stake(index: number, apiUrl: string, lastDigestHeight = 288): NodeEndpoint {
  return { stakeId: index.toString(16).padStart(64, '0'), apiUrl, lastDigestHeight };
}

// Every node of a case is one this site may connect to, unless the case says otherwise.
async function probe(endpoints: NodeEndpoint[], configuredUrls: string[], nodes: Record<string, FakeNode>) {
  const digestHeights: number[] = [];
  const createdUrls: string[] = [];
  const directory = await probeNodeDirectory({
    sources: [{ nodes: async () => endpoints }],
    configuredUrls,
    connectableUrls: [...configuredUrls, ...endpoints.map((endpoint) => endpoint.apiUrl)],
    network: 'regtest',
    createClient: (url) => {
      createdUrls.push(url);
      return fakeClient(nodes[url] ?? { offline: true }, digestHeights);
    },
  });
  return { directory, digestHeights, createdUrls };
}

describe('node directory entries', () => {
  it('keeps the newest URL per stake, skips configured staked nodes and lists the other observers once', () => {
    const entries = listNodeDirectoryEntries([
      [stake(1, 'https://one.test', 144), stake(2, 'http://plain.test')],
      [stake(1, 'https://one-new.test/', 288)],
    ], ['https://one-new.test', 'http://plain.test/', 'https://observer.test/', 'https://observer.test'], 'signet');
    expect(entries).toEqual([
      { apiUrl: 'https://one-new.test', probeUrl: 'https://one-new.test', role: 'staked',
        stakeId: stake(1, '').stakeId, lastDigestHeight: 288 },
      // Plain HTTP is not used outside regtest: the node is listed once, but never asked.
      { apiUrl: 'http://plain.test', probeUrl: null, role: 'staked', stakeId: stake(2, '').stakeId,
        lastDigestHeight: 288 },
      { apiUrl: 'https://observer.test', probeUrl: 'https://observer.test', role: 'observer', stakeId: null,
        lastDigestHeight: null },
    ]);
  });
});

describe('probeNodeDirectory', () => {
  it('compares roots at the lowest answering height and marks the node off the two-thirds root', async () => {
    const { directory, digestHeights } = await probe(
      [stake(1, 'http://s1.test'), stake(2, 'http://s2.test'), stake(3, 'http://s3.test'), stake(4, 'http://s4.test')],
      ['http://s1.test', 'http://observer.test'],
      {
        'http://s1.test': { height: 12, root: rootA },
        'http://s2.test': { height: 11, root: rootA },
        'http://s3.test': { height: 12, root: rootB },
        'http://s4.test': { offline: true },
        'http://observer.test': { height: 12, root: rootA },
      },
    );
    expect(directory.comparedAtHeight).toBe(11);
    expect(digestHeights).toEqual([11, 11, 11, 11]);
    expect(directory.stakedNodeCount).toBe(4);
    expect(directory.observerNodeCount).toBe(1);
    expect(directory.rows.map((row) => [row.apiUrl, row.role, row.reachability, row.height, row.rootAgreement]))
      .toEqual([
        ['http://s1.test', 'staked', 'online', 12, 'agrees'],
        ['http://s2.test', 'staked', 'online', 11, 'agrees'],
        ['http://s3.test', 'staked', 'online', 12, 'differs'],
        ['http://s4.test', 'staked', 'offline', null, 'unknown'],
        ['http://observer.test', 'observer', 'online', 12, 'agrees'],
      ]);
  });

  it('reports no agreed root when no root has two thirds of the answering nodes', async () => {
    const { directory } = await probe([stake(1, 'http://s1.test'), stake(2, 'http://s2.test')], [], {
      'http://s1.test': { root: rootA },
      'http://s2.test': { root: rootB },
    });
    expect(directory.rows.map((row) => row.rootAgreement)).toEqual(['no_agreed_root', 'no_agreed_root']);
  });

  it('leaves a node for another network and a node without a root at that height out of the vote', async () => {
    const { directory } = await probe([stake(1, 'http://s1.test'), stake(2, 'http://s2.test')],
      ['http://other.test'], {
        'http://s1.test': { root: rootA },
        'http://s2.test': { root: rootB, digestFails: true },
        'http://other.test': { root: rootB, network: 'signet', height: 5 },
      });
    expect(directory.comparedAtHeight).toBe(10);
    expect(directory.rows.map((row) => [row.reachability, row.height, row.rootAgreement])).toEqual([
      ['online', 10, 'agrees'],
      ['online', 10, 'unknown'],
      ['incompatible', 5, 'unknown'],
    ]);
  });

  it(`asks at most ${MAX_PROBED_NODES} nodes and lists the rest as not checked`, async () => {
    const endpoints = Array.from({ length: MAX_PROBED_NODES + 2 }, (_value, index) =>
      stake(index + 1, `http://s${index + 1}.test`));
    const nodes = Object.fromEntries(endpoints.map((endpoint) => [endpoint.apiUrl, { root: rootA }]));
    const { directory, createdUrls } = await probe(endpoints, [], nodes);
    expect(createdUrls).toHaveLength(20);
    expect(directory.rows.filter((row) => row.reachability === 'online')).toHaveLength(20);
    expect(directory.rows.slice(20).map((row) => [row.apiUrl, row.reachability, row.rootAgreement])).toEqual([
      ['http://s21.test', 'unchecked', 'unknown'],
      ['http://s22.test', 'unchecked', 'unknown'],
    ]);
  });

  it('still lists the configured nodes when none of them can list the staked nodes', async () => {
    const directory = await probeNodeDirectory({
      sources: [{ nodes: async () => { throw new TypeError('network'); } }],
      configuredUrls: ['http://observer.test'],
      connectableUrls: ['http://observer.test'],
      network: 'regtest',
      createClient: () => fakeClient({ offline: true }, []),
    });
    expect(directory).toEqual({
      rows: [{ apiUrl: 'http://observer.test', probeUrl: 'http://observer.test', role: 'observer', stakeId: null,
        lastDigestHeight: null, reachability: 'offline', height: null, runningVersion: null,
        rootAgreement: 'unknown' }],
      stakedNodeCount: 0,
      observerNodeCount: 1,
      stakedListAvailable: false,
      comparedAtHeight: null,
    });
  });

  it('leaves a node that has not read the first block out of the comparison', async () => {
    const { directory, digestHeights } = await probe([stake(1, 'http://s1.test'), stake(2, 'http://s2.test')], [], {
      'http://s1.test': { height: -1 },
      'http://s2.test': { height: 0, root: rootA },
    });
    expect(directory.comparedAtHeight).toBe(0);
    expect(digestHeights).toEqual([0]);
    expect(directory.rows.map((row) => [row.height, row.rootAgreement])).toEqual([[-1, 'unknown'], [0, 'agrees']]);
  });

  it('shows nodes without a root at the compared height as unknown, not as agreeing', async () => {
    const { directory } = await probe([stake(1, 'http://s1.test'), stake(2, 'http://s2.test')], [], {
      'http://s1.test': { root: null },
      'http://s2.test': { root: null },
    });
    expect(directory.rows.map((row) => row.rootAgreement)).toEqual(['unknown', 'unknown']);
  });

  it('asks a node with several stakes once and counts its root once', async () => {
    const { directory, createdUrls } = await probe(
      [stake(1, 'http://shared.test'), stake(2, 'http://shared.test/'), stake(3, 'http://shared.test'),
        stake(4, 'http://s4.test'), stake(5, 'http://s5.test')],
      [],
      {
        'http://shared.test': { root: rootB },
        'http://s4.test': { root: rootA },
        'http://s5.test': { root: rootA },
      },
    );
    expect(createdUrls).toEqual(['http://shared.test', 'http://s4.test', 'http://s5.test']);
    // Two of three machines report rootA: with one vote per stake rootB would have had three of five.
    expect(directory.rows.map((row) => row.rootAgreement)).toEqual(['differs', 'differs', 'differs', 'agrees',
      'agrees']);
    expect(directory.stakedNodeCount).toBe(5);
  });
});
