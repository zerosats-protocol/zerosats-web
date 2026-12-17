import { describe, expect, it, vi } from 'vitest';

const load = vi.hoisted(() => ({ available: false }));
vi.mock('../src/api/node-client-validation', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/api/node-client-validation')>();
  return { ...original, loadResponseChecks: () => load.available
    ? original.loadResponseChecks() : Promise.reject(new Error('old file name')) };
});
import type { NodeApiClient } from '../src/api/node-client';
import { createNodePool } from '../src/api/node-pool';
import recordedStatus from './fixtures/node-api-regtest/status.json';
import { nodeParamsView } from './helpers/node-params-view';

// The /params comparison is loaded with the first node answer. A node it has not compared is not used.
describe('a node whose /params could not be compared', () => {
  const check = (params: unknown) => createNodePool([], {
    network: 'regtest',
    clients: [{ url: 'http://node.test', status: async () => recordedStatus,
      params: async () => params } as unknown as NodeApiClient],
  }).checkEachNode();

  it('is left out while the comparison cannot be loaded, and judged once it can', async () => {
    const unread = await check(nodeParamsView());
    expect(unread.nodes).toEqual([]);
    expect(unread.warnings).toEqual([{ url: 'http://node.test', code: 'SITE_MODULE_UNAVAILABLE' }]);
    load.available = true;
    expect((await check(nodeParamsView())).nodes).toHaveLength(1);
    const wrong = await check({ ...nodeParamsView(), ATOMIC_PER_ZSAT: '1' });
    expect(wrong.nodes).toEqual([]);
    expect(wrong.warnings[0]).toMatchObject({ code: 'STATUS_VIEW_MISMATCH', field: 'params.ATOMIC_PER_ZSAT' });
  });
});
