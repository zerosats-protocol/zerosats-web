import { readFile } from 'node:fs/promises';
import { expect, type APIRequestContext } from '@playwright/test';
import { REGTEST_WALLET_HELPER_URL } from './regtest-nodes-ports';
import {
  MINING_CAP_BASE_MS,
  MINING_CAP_PER_BLOCK_MS,
  STALL_LIMIT_MS,
  STATUS_POLL_MS,
} from './regtest-mining-wait';

// Short batches provide frequent height checkpoints while avoiding one request per block.
const BATCH_BLOCKS = 20;

type ValidatorConfig = {
  nodes?: { unstake_delay_blocks?: number };
};

export async function getRegtestUnstakeDelayBlocks(): Promise<number> {
  const configPath = new URL('../../../node_modules/zerosats-validator/config.json', import.meta.url);
  const config = JSON.parse(await readFile(configPath, 'utf8')) as ValidatorConfig;
  const delayBlocks = config.nodes?.unstake_delay_blocks;
  if (!Number.isSafeInteger(delayBlocks) || (delayBlocks ?? 0) <= 0) {
    throw new Error('validator config has an invalid nodes.unstake_delay_blocks value');
  }
  return delayBlocks as number;
}

export async function mineUnstakeDelay(request: APIRequestContext, delayBlocks: number): Promise<number> {
  const startedAt = Date.now();
  const capMs = MINING_CAP_BASE_MS + delayBlocks * MINING_CAP_PER_BLOCK_MS;
  const deadline = startedAt + capMs;
  let lastProgressAt = startedAt;
  let currentHeight = await getHeight(request);
  const targetHeight = currentHeight + delayBlocks;

  while (currentHeight < targetHeight) {
    const batchStartHeight = currentHeight;
    const batchSize = Math.min(BATCH_BLOCKS, targetHeight - currentHeight);
    const batchStartedAt = Date.now();
    const response = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine-and-wait`, {
      data: { blocks: batchSize },
      timeout: Math.min(STALL_LIMIT_MS, Math.max(1, deadline - Date.now())),
    });
    expect(response.ok(), await response.text()).toBe(true);
    const batchResult = await response.json() as { tipHeight: number };
    expect(batchResult.tipHeight).toBe(batchStartHeight + batchSize);
    currentHeight = await getHeight(request);
    expect(currentHeight).toBe(batchStartHeight + batchSize);
    const elapsedMs = Date.now() - batchStartedAt;
    console.info(`UNSTAKE mining batch: ${batchSize} blocks, height=${currentHeight}, elapsed=${elapsedMs}ms`);
    if (currentHeight > targetHeight) {
      throw new Error(`regtest mining passed UNSTAKE target ${targetHeight} at height ${currentHeight}`);
    }
    if (currentHeight >= targetHeight) break;
    lastProgressAt = Date.now();
    if (Date.now() - lastProgressAt >= STALL_LIMIT_MS) {
      throw new Error(`regtest mining stalled at height ${currentHeight}; target ${targetHeight}`);
    }
    if (Date.now() >= deadline) {
      throw new Error(`regtest mining exceeded ${capMs}ms cap at height ${currentHeight}`);
    }
    await new Promise(resolve => setTimeout(resolve, STATUS_POLL_MS));
  }
  return currentHeight;
}

async function getHeight(request: APIRequestContext): Promise<number> {
  const response = await request.get(`${REGTEST_WALLET_HELPER_URL}/height`);
  expect(response.ok()).toBe(true);
  const status = await response.json() as { height: number };
  expect(Number.isSafeInteger(status.height)).toBe(true);
  return status.height;
}
