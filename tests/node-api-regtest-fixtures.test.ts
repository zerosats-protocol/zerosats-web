import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NodeApiClient, NodeApiError } from '../src/api/node-client';
import { checkNodeParams } from '../src/node/protocol-check';
import { MAX_CLAIM_OWNERS } from 'zerosats-validator/consensus/params';
import { TAPROOT_NUMS_KEY } from 'zerosats-validator/consensus/browser';
import * as consensusParams from 'zerosats-validator/consensus/params';

const fixtureDirectory = new URL('./fixtures/node-api-regtest/', import.meta.url);
const fixture = (name: string): unknown => JSON.parse(
  readFileSync(new URL(`${name}.json`, fixtureDirectory), 'utf8'),
);

function clientFor(responseByPath: Record<string, unknown>) {
  return new NodeApiClient('http://regtest-node.test', {
    retryDelaysMs: [],
    fetcher: async (input) => {
      const path = new URL(String(input)).pathname;
      const response = responseByPath[path];
      if (path === '/merkle/path/1') {
        return new Response(JSON.stringify(fixture('merkle-path-unknown')), { status: 404 });
      }
      return new Response(JSON.stringify(response), { status: 200 });
    },
  });
}

describe('real regtest node API fixtures', () => {
  it('accepts the real status response with its fallbackHeight and ignores extra fields', async () => {
    const actualStatus = fixture('status') as Record<string, unknown>;
    const market = actualStatus.market as Record<string, unknown>;
    const client = clientFor({
      '/status': { ...actualStatus, extraStatusField: 'ignored', market: { ...market, futureField: true } },
    });
    const status = await client.status();
    expect(status.height).toBe(8);
    expect(status.market?.fallbackHeight).toBe(13104);
    expect(status).not.toHaveProperty('extraStatusField');
    expect(status.market).not.toHaveProperty('futureField');
  });

  it('accepts the real params response and matches every local consensus export', async () => {
    const params = fixture('params') as Record<string, unknown>;
    const client = clientFor({ '/params': params });
    const received = await client.params();
    // Every exported constant, and nothing else (functions such as requiredVouchers are not node data).
    const localConstants = Object.entries(consensusParams)
      .filter(([, value]) => typeof value !== 'function')
      .map(([name]) => name);
    expect(Object.keys(received).sort()).toEqual(localConstants.sort());
    expect(received.ATOMIC_PER_ZSAT).toBe('100000000');
    expect(received.ATOMIC_PER_SHARE).toBe(consensusParams.ATOMIC_PER_SHARE.toString());
    expect(received.ZSAT_PER_SHARE).toBe(consensusParams.ZSAT_PER_SHARE.toString());
    expect(received.REFERRAL_REWARD_ATOMIC_PER_SHARE).toBe(consensusParams.REFERRAL_REWARD_ATOMIC_PER_SHARE.toString());
    const compatibleParams = structuredClone(received);
    const mintParameters = compatibleParams.NETWORK_MINT_PARAMETERS as Record<string, Record<string, unknown>>;
    for (const mint of Object.values(mintParameters)) delete mint.privacyPayoutAddress;
    expect(checkNodeParams({ ...compatibleParams, MAX_CLAIM_OWNERS, TAPROOT_NUMS_KEY }, 'regtest'))
      .toEqual({ ok: true });
  });

  it('accepts the real market lots response', async () => {
    const lots = fixture('market-lots') as Record<string, unknown>;
    const client = clientFor({ '/market/lots': lots });
    const result = await client.marketLots();
    expect(result.height).toBe(15273);
    expect(result.total).toBe(2);
    expect(result.lots).toHaveLength(2);
    expect(result.lots[0]?.unitPriceSats).toBe(10);
  });

  it('accepts the real market price response and ignores its unknown price tick fields', async () => {
    const price = fixture('market-price') as Record<string, unknown>;
    const client = clientFor({ '/market/price': price });
    const result = await client.marketPrice();
    expect(result?.height).toBe(8);
    expect(result?.currentPrice).toBeNull();
    expect(result?.priceDownTicksRemaining).toBe(6);
    expect(result?.nextPriceDownAllowedHeight).toBe(8);
  });

  it('accepts the real mint stage response and validates its published stage table', async () => {
    const mint = fixture('mint-stage') as Record<string, unknown>;
    const client = clientFor({ '/mint/stage': mint });
    const result = await client.mintStage();
    expect(result.height).toBe(8);
    expect(result.currentStage).toBe(1);
    expect(result.soldInCurrentStage).toBe(0);
    expect(result.totalSold).toBe(0);
    expect(result.stages).toHaveLength(21);
    expect(result.stages[0]).toEqual({ stage: 1, priceSatsPerZsat: 10, priceSatsPerShare: 100_000 });
  });

  it('accepts the real notes scan response and returns its block range', async () => {
    const notes = fixture('notes-scan') as Record<string, unknown>;
    const client = clientFor({ '/notes/scan': notes });
    const result = await client.notesScan(1, 144);
    expect(result.height).toBe(8);
    expect(result.blocks).toHaveLength(8);
    expect(result.blocks[0]).toMatchObject({ height: 1, firstLeafIndex: 0, leafCount: 0, payloads: [] });
    expect(result.blocks[7]?.height).toBe(8);
  });

  it('accepts the real digest and nullifier responses', async () => {
    const digests = fixture('digests-8') as Record<string, unknown>;
    const nullifiers = fixture('nullifiers') as Record<string, unknown>;
    const client = clientFor({ '/digests/8': digests, '/nullifiers/1': nullifiers });
    const digestResult = await client.digests(8);
    expect(digestResult.height).toBe(8);
    expect(digestResult.localRoot).toBe('97acedb2045eb58d74e3efbad858a6f1d9fbf295d514c6c199540cbb4e95ae8d');
    expect(digestResult.digests).toEqual([]);
    expect(await client.nullifier('1')).toEqual({ height: 8, nullifier: '1', spent: false });
  });

  it('maps the real unknown Merkle commitment response to the typed 404 error', async () => {
    const client = clientFor({});
    await expect(client.merklePath('1')).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    await expect(client.merklePath('1')).rejects.toBeInstanceOf(NodeApiError);
  });

  it('includes the endpoint and invalid field in shape errors without echoing the field value', async () => {
    const client = clientFor({ '/status': {
      network: 12345, height: 8, ruleVersion: 1,
      stateRoot: '97acedb2045eb58d74e3efbad858a6f1d9fbf295d514c6c199540cbb4e95ae8d',
      market: null, syncStoppedAtHeight: null,
    } });
    let rejection: unknown;
    try {
      await client.status();
    } catch (error) {
      rejection = error;
    }
    expect(rejection).toMatchObject({ code: 'INVALID_RESPONSE', field: 'status.network' });
    expect((rejection as Error).message).toContain('/status');
    expect((rejection as Error).message).toContain('status.network');
    expect((rejection as Error).message).not.toContain('12345');
  });
});
