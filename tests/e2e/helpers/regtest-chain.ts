import { expect, type APIRequestContext } from '@playwright/test';
import { REGTEST_WALLET_HELPER_URL } from './regtest-nodes-ports';

async function post<T>(request: APIRequestContext, path: string, data: unknown): Promise<T> {
  const response = await request.post(`${REGTEST_WALLET_HELPER_URL}${path}`, { data, timeout: 5 * 60_000 });
  expect(response.ok(), await response.text()).toBe(true);
  return await response.json() as T;
}

// Replaces the last `depth` blocks with empty ones; their transactions wait in the mempool again.
export const reorg = (request: APIRequestContext, depth: number) =>
  post<{ tipHeight: number }>(request, '/reorg', { depth });

export const mineTransactions = (request: APIRequestContext, txids: readonly string[]) =>
  post<{ tipHeight: number }>(request, '/mine-transactions', { txids });

export const mineBlocks = (request: APIRequestContext, blocks: number) =>
  post<{ tipHeight: number }>(request, '/mine-and-wait', { blocks });

export async function mempoolTxids(request: APIRequestContext): Promise<string[]> {
  const response = await request.get(`${REGTEST_WALLET_HELPER_URL}/mempool`);
  expect(response.ok()).toBe(true);
  return (await response.json() as { txids: string[] }).txids;
}

// A block takes a transaction only after the ones it spends from.
export async function parentsFirst(request: APIRequestContext, txids: readonly string[]) {
  const parents = new Map(await Promise.all(txids.map(async (txid) => {
    const raw = await (await request.get(`${REGTEST_WALLET_HELPER_URL}/raw-tx?txid=${txid}`)).json() as {
      vin: Array<{ txid: string }>;
    };
    return [txid, raw.vin.map((input) => input.txid).filter((parent) => txids.includes(parent))] as const;
  })));
  const ordered: string[] = [];
  while (ordered.length < txids.length) {
    const next = txids.find((txid) => !ordered.includes(txid)
      && parents.get(txid)!.every((parent) => ordered.includes(parent)));
    if (next === undefined) throw new Error('the transactions spend each other');
    ordered.push(next);
  }
  return ordered;
}
