import type { Locator, Page, TestInfo } from '@playwright/test';
import { NETWORK_MINT_PARAMETERS } from 'zerosats-validator/consensus/params';

// The regtest mint window, from the validator's mint parameters.
export const MINT_WINDOW_BLOCKS = NETWORK_MINT_PARAMETERS.regtest.durationBlocks;
export const STALL_LIMIT_MS = 3 * 60_000;
export const MINING_CAP_BASE_MS = 5 * 60_000;
// Measured on the Mac mini (2026-11-20): generatetoaddress made 6,104 blocks in 575.5 s, about 94 ms per block, so the
// 12,096-block window takes about 19 minutes. 25 ms per block capped it at about 10 minutes and failed at height 6,274
// while blocks were still coming; 150 ms leaves room on a slower machine, and the stall limit still catches a hang.
export const MINING_CAP_PER_BLOCK_MS = 150;
export const STATUS_POLL_MS = 1_000;

export type RegtestMiningStatus = {
  height: number;
  mining: { active: boolean; error: string | null; targetHeight: number; batches?: MiningBatch[] } | null;
};

export type MiningBatch = {
  height: number;
  generateMs: number;
  followerWaitMs: number;
};

type WaitOptions = {
  getStatus: () => Promise<RegtestMiningStatus>;
  isWindowEndVisible: () => Promise<boolean>;
  blockCount: number;
  now?: () => number;
  sleep?: (milliseconds: number) => Promise<void>;
  onProgress?: (summary: string) => void;
  onFailure?: (summary: string) => void;
};

export function miningCapMs(blockCount: number): number {
  if (!Number.isSafeInteger(blockCount) || blockCount < 0) {
    throw new RangeError('block count must be a nonnegative safe integer');
  }
  return MINING_CAP_BASE_MS + blockCount * MINING_CAP_PER_BLOCK_MS;
}

export function formatBatchSummary(batches: MiningBatch[]): string {
  if (batches.length === 0) return 'no mining batches recorded';
  const generatedMs = batches.reduce((sum, batch) => sum + batch.generateMs, 0);
  const followerWaitMs = batches.reduce((sum, batch) => sum + batch.followerWaitMs, 0);
  const lastHeight = batches[batches.length - 1].height;
  return `mining batches=${batches.length}, last height=${lastHeight}, generate=${generatedMs}ms, follower wait=${followerWaitMs}ms`;
}

export async function waitForMintWindowEnd(options: WaitOptions): Promise<RegtestMiningStatus> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((milliseconds) => new Promise(resolve => setTimeout(resolve, milliseconds)));
  const startedAt = now();
  const capAt = startedAt + miningCapMs(options.blockCount);
  let lastAdvanceAt = startedAt;
  let lastHeight: number | null = null;

  while (true) {
    const status = await options.getStatus();
    if (status.mining?.error) {
      options.onFailure?.(formatBatchSummary(status.mining.batches ?? []));
      throw new Error(status.mining.error);
    }
    if (lastHeight === null || status.height > lastHeight) {
      lastHeight = status.height;
      lastAdvanceAt = now();
    }
    if (!status.mining?.active && await options.isWindowEndVisible()) {
      options.onProgress?.(formatBatchSummary(status.mining?.batches ?? []));
      return status;
    }
    if (now() - lastAdvanceAt >= STALL_LIMIT_MS) {
      options.onFailure?.(formatBatchSummary(status.mining?.batches ?? []));
      throw new Error(`regtest mining stalled at height ${status.height}; target ${status.mining?.targetHeight ?? 'unknown'}`);
    }
    if (now() >= capAt) {
      options.onFailure?.(formatBatchSummary(status.mining?.batches ?? []));
      throw new Error(`regtest mining exceeded ${miningCapMs(options.blockCount)}ms cap at height ${status.height}`);
    }
    await sleep(STATUS_POLL_MS);
  }
}

export async function waitForMintWindowEndOnPage(page: Page, windowEndStatus: Locator, testInfo: TestInfo) {
  return waitForMintWindowEnd({
    blockCount: MINT_WINDOW_BLOCKS,
    getStatus: async () => {
      const response = await page.request.get('/api/regtest/status');
      if (!response.ok()) throw new Error(`regtest status request failed: HTTP ${response.status()}`);
      return response.json() as Promise<RegtestMiningStatus>;
    },
    isWindowEndVisible: () => windowEndStatus.isVisible(),
    onProgress: summary => testInfo.attach('regtest-mining-summary', {
      body: summary,
      contentType: 'text/plain',
    }),
    onFailure: summary => testInfo.attach('regtest-mining-failure-batches', {
      body: summary,
      contentType: 'text/plain',
    }),
  });
}
