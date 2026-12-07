import { describe, expect, it } from 'vitest';
import { discoverNodeUrls, usableNodeUrl } from '../src/api/node-discovery';
import { NodeApiClient } from '../src/api/node-client';

// The /nodes answer the validator will serve (stakeId, apiUrl, lastDigestHeight per staked node).
const NODES_FIXTURE = [
  { stakeId: 'aa'.repeat(32), apiUrl: 'https://node-a.example', lastDigestHeight: 900 },
  { stakeId: 'bb'.repeat(32), apiUrl: 'https://node-b.example/', lastDigestHeight: 901 },
  { stakeId: 'cc'.repeat(32), apiUrl: 'http://node-c.example', lastDigestHeight: 902 },
  { stakeId: 'dd'.repeat(32), apiUrl: 'https://node-d.example', lastDigestHeight: 903 },
  { stakeId: 'ee'.repeat(32), apiUrl: 'https://user:pw@node-e.example', lastDigestHeight: 904 },
];
const identityOrder = (count: number) => Array.from({ length: count }, (_value, index) => index);

function source(url: string, nodes: () => Promise<typeof NODES_FIXTURE>) {
  return { url, nodes };
}

describe('node discovery', () => {
  it('keeps only https URLs outside regtest and allows http on regtest', () => {
    expect(usableNodeUrl('http://node-c.example', 'signet')).toBeNull();
    expect(usableNodeUrl('https://node-b.example/', 'signet')).toBe('https://node-b.example');
    expect(usableNodeUrl('http://127.0.0.1:8080', 'regtest')).toBe('http://127.0.0.1:8080');
    expect(usableNodeUrl('https://user:pw@node-e.example', 'mainnet')).toBeNull();
  });

  it('merges the bootstrap lists and samples three usable nodes', async () => {
    const urls = await discoverNodeUrls({
      bootstrap: [
        source('https://boot-1.example', async () => NODES_FIXTURE.slice(0, 3)),
        source('https://boot-2.example', async () => NODES_FIXTURE.slice(1)),
      ],
      connectableUrls: NODES_FIXTURE.map((node) => node.apiUrl),
      network: 'signet',
      order: (count) => identityOrder(count).reverse(),
    });
    expect(urls).toEqual(['https://node-d.example', 'https://node-b.example', 'https://node-a.example']);
  });

  it('falls back to the bootstrap nodes when none answers with a usable URL', async () => {
    const urls = await discoverNodeUrls({
      bootstrap: [
        source('https://boot-1.example', async () => { throw new Error('404'); }),
        source('https://boot-2.example', async () => [NODES_FIXTURE[2]]),
      ],
      connectableUrls: ['https://boot-1.example', 'https://boot-2.example', NODES_FIXTURE[2].apiUrl],
      network: 'signet',
      order: identityOrder,
    });
    expect(urls).toEqual(['https://boot-1.example', 'https://boot-2.example']);
  });

  it('reads the node list from the /nodes answer', async () => {
    const client = new NodeApiClient('https://boot.example', {
      fetcher: async () => new Response(JSON.stringify({ height: 900, nodes: NODES_FIXTURE.slice(0, 2) }),
        { status: 200 }),
      retryDelaysMs: [],
    });
    expect(await client.nodes()).toEqual(NODES_FIXTURE.slice(0, 2));
  });

  it('rejects a malformed /nodes answer in the client', async () => {
    const client = new NodeApiClient('https://boot.example', {
      fetcher: async () => new Response(JSON.stringify({ height: 9, nodes: [{ stakeId: '', apiUrl: 5 }] }),
        { status: 200 }),
      retryDelaysMs: [],
    });
    await expect(client.nodes()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});

describe('nodes-mode transaction reads', () => {
  const clientAnswering = (body: unknown) => new NodeApiClient('https://node.example', {
    fetcher: async () => new Response(JSON.stringify(body), { status: 200 }),
    retryDelaysMs: [],
  });

  const target = (feeRateSatPerVb: number, estimated = true) => ({ feeRateSatPerVb, exactSatPerVb: 1.2, estimated });

  it('reads the 1, 3 and 6 block targets of /fees', async () => {
    const answer = { targets: { 1: target(5), 3: target(3), 6: target(1, false) }, maxFeeRateSatPerVb: 1_000 };
    expect(await clientAnswering(answer).fees()).toEqual({ targets: {
      1: { feeRateSatPerVb: 5, estimated: true },
      3: { feeRateSatPerVb: 3, estimated: true },
      6: { feeRateSatPerVb: 1, estimated: false },
    } });
  });

  it('rejects a /fees answer with a missing target, a fractional rate or one above the wallet cap', async () => {
    const bodies = [
      { targets: { 1: target(5), 3: target(3) } },
      { targets: { 1: target(5.5), 3: target(3), 6: target(1) } },
      { targets: { 1: target(1_001), 3: target(3), 6: target(1) } },
    ];
    for (const body of bodies) {
      await expect(clientAnswering(body).fees()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    }
  });
});
