import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateLotsResponse, validateScanResponse } from '../src/api/node-client-validation';
import { validateResponse } from '../src/api/node-response-validation';

const fixtureDirectory = new URL('./fixtures/node-api-regtest/', import.meta.url);
const readFixture = (name: string): unknown => JSON.parse(
  readFileSync(new URL(`${name}.json`, fixtureDirectory), 'utf8'),
);

type WireKind = 'string' | 'number';
type FieldCheck = { field: string; kind: WireKind };
type EndpointCheck = { endpoint: string; response: unknown; fields: FieldCheck[] };

const endpoints: EndpointCheck[] = [
  { endpoint: '/status', response: readFixture('status'), fields: [
    { field: 'height', kind: 'number' }, { field: 'ruleVersion', kind: 'number' },
    { field: 'stats.validNodeCount', kind: 'number' }, { field: 'stats.mintSoldAtomic', kind: 'string' },
    { field: 'stats.minimumStakeAtomic', kind: 'string' },
  ] },
  { endpoint: '/params', response: readFixture('params'), fields: [
    { field: 'ATOMIC_PER_SHARE', kind: 'string' }, { field: 'MIN_BUY_TOTAL_SATS', kind: 'string' },
    { field: 'PRICE_EVAL_INTERVAL_BLOCKS', kind: 'number' }, { field: 'NODE_FEE_BPS', kind: 'number' },
  ] },
  { endpoint: '/market/lots', response: readFixture('market-lots'), fields: [
    { field: 'height', kind: 'number' }, { field: 'total', kind: 'number' },
    { field: 'lots.0.unitPriceSats', kind: 'number' }, { field: 'lots.0.priceSats', kind: 'string' },
    { field: 'lots.0.valueAtomic', kind: 'string' }, { field: 'lots.0.lotIndex', kind: 'number' },
  ] },
  { endpoint: '/market/price', response: {
    ...(readFixture('market-price') as Record<string, unknown>),
    openLotAtomicByPrice: { '10': '1000000' }, burnBpsAtPrice: { '10': 250 },
  }, fields: [
    { field: 'height', kind: 'number' }, { field: 'nextEvaluationHeight', kind: 'number' },
    { field: 'priceDownTicksRemaining', kind: 'number' }, { field: 'openLotAtomicByPrice.10', kind: 'string' },
    { field: 'burnBpsAtPrice.10', kind: 'number' },
  ] },
  { endpoint: '/mint/stage', response: readFixture('mint-stage'), fields: [
    { field: 'height', kind: 'number' }, { field: 'mintSoldAtomic', kind: 'string' },
    { field: 'soldShares', kind: 'number' }, { field: 'stages.0.priceSatsPerZsat', kind: 'number' },
  ] },
  { endpoint: '/notes/scan', response: readFixture('notes-scan'), fields: [
    { field: 'height', kind: 'number' }, { field: 'blocks.0.height', kind: 'number' },
    { field: 'blocks.0.noteRoot', kind: 'string' }, { field: 'blocks.0.leafCount', kind: 'number' },
  ] },
  { endpoint: '/digests/8', response: readFixture('digests-8'), fields: [
    { field: 'height', kind: 'number' }, { field: 'localRoot', kind: 'string' },
  ] },
  { endpoint: '/nullifiers/1', response: readFixture('nullifiers'), fields: [
    { field: 'height', kind: 'number' }, { field: 'nullifier', kind: 'string' },
  ] },
  { endpoint: '/merkle/path/1', response: {
    height: 8, commitment: '1', leafIndex: 0, pathElements: ['2'], pathIndices: [0], root: '3',
  }, fields: [
    { field: 'height', kind: 'number' }, { field: 'commitment', kind: 'string' },
    { field: 'leafIndex', kind: 'number' }, { field: 'pathElements.0', kind: 'string' },
  ] },
  { endpoint: '/status-view', response: { height: 15273, market: { currentRefHeight: 15272,
    allowedRefHeights: [15270, 15271] }, referrers: [['owner', { payoutSeq: '9007199254740993' }]] }, fields: [
    { field: 'height', kind: 'number' }, { field: 'market.currentRefHeight', kind: 'number' },
    { field: 'market.allowedRefHeights.0', kind: 'number' }, { field: 'referrers.0.1.payoutSeq', kind: 'string' },
  ] },
  { endpoint: '/fees', response: { targets: Object.fromEntries(['1', '3', '6'].map((blocks) => [blocks,
    { feeRateSatPerVb: 12, estimated: true }])) }, fields: [
    { field: 'targets.3.feeRateSatPerVb', kind: 'number' },
  ] },
  { endpoint: '/nodes', response: { height: 8, nodes: [{ stakeId: 'stake-id', apiUrl: 'https://node.test',
    lastDigestHeight: 8 }] }, fields: [{ field: '0.lastDigestHeight', kind: 'number' }] },
  { endpoint: '/relay/tx', response: { txid: 'a'.repeat(64) }, fields: [{ field: 'txid', kind: 'string' }] },
];

function fieldValue(value: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((current, part) => {
    if (Array.isArray(current)) return current[Number(part)];
    if (current !== null && typeof current === 'object') {
      return (current as Record<string, unknown>)[part];
    }
    return undefined;
  }, value);
}

describe('node API wire field types', () => {
  it.each(endpoints)('$endpoint preserves the documented JSON kinds', async ({ endpoint, response, fields }) => {
    // /notes/scan and /market/lots answers are checked by checks loaded on demand (node-client-validation.ts).
    const validated = endpoint.startsWith('/notes/scan') ? await validateScanResponse(endpoint, response, undefined)
      : endpoint.startsWith('/market/lots') ? await validateLotsResponse(endpoint, response)
        : validateResponse(endpoint, response);
    for (const { field, kind } of fields) {
      expect(typeof fieldValue(validated, field), `${endpoint} ${field}`).toBe(kind);
    }
  });

  it('rejects a JSON number where an amount decimal string is required', async () => {
    const marketLots = readFixture('market-lots') as { lots: Array<Record<string, unknown>> };
    marketLots.lots[0]!.priceSats = 100_000;
    await expect(validateLotsResponse('/market/lots', marketLots)).rejects.toThrowError(/priceSats/);
  });

  it('rejects a decimal string where a small JSON integer is required', async () => {
    const marketLots = readFixture('market-lots') as { lots: Array<Record<string, unknown>> };
    marketLots.lots[0]!.unitPriceSats = '10';
    await expect(validateLotsResponse('/market/lots', marketLots)).rejects.toThrowError(/unitPriceSats/);
  });

  it('rejects a number where a params atomic amount decimal string is required', () => {
    const params = readFixture('params') as Record<string, unknown>;
    params.ATOMIC_PER_SHARE = 1_000_000_000_000;
    expect(() => validateResponse('/params', params)).toThrowError(/ATOMIC_PER_SHARE/);
  });

  it('rejects a JSON number for a status-view payout sequence', () => {
    const statusView = { referrers: [['owner', { payoutSeq: 9_007_199_254_740_993 }]] };
    expect(() => validateResponse('/status-view', statusView)).toThrowError(/payoutSeq/);
  });
});
