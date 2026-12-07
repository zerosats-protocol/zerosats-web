import { getRegtestMiningBatches, recordRegtestMiningBatch, type RegtestMiningBatch } from './regtest-chain';

export type MiningJob = {
  targetHeight: number;
  active: boolean;
  error: string | null;
  batches: RegtestMiningBatch[];
};

export async function runRegtestMiningJob(job: MiningJob, options: {
  getHeight: () => Promise<number>;
  mineBatch: (blockCount: number) => Promise<void>;
  syncFollower: () => Promise<void>;
  now?: () => number;
}) {
  try {
    const now = options.now ?? Date.now;
    const currentHeight = await options.getHeight();
    const remainingBlocks = Math.max(0, job.targetHeight - currentHeight);
    for (const batchSize of getRegtestMiningBatches(remainingBlocks)) {
      const startedAt = now();
      await options.mineBatch(batchSize);
      const generatedAt = now();
      await options.syncFollower();
      const followerCaughtUpAt = now();
      const height = await options.getHeight();
      job.batches.push(recordRegtestMiningBatch(height, startedAt, generatedAt, followerCaughtUpAt));
    }
  } catch (error) {
    job.error = error instanceof Error ? error.message : String(error);
  } finally {
    job.active = false;
  }
}
