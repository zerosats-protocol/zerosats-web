import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { validator } from './regtest-paths';

const MAX_BLOCKS_PER_MINE_RPC = 1_000;

export function getRegtestMiningBatches(blockCount: number): number[] {
  if (!Number.isSafeInteger(blockCount) || blockCount < 0) {
    throw new RangeError('regtest block count must be a nonnegative safe integer');
  }
  const batches: number[] = [];
  let remainingBlocks = blockCount;
  while (remainingBlocks > 0) {
    const batchSize = Math.min(remainingBlocks, MAX_BLOCKS_PER_MINE_RPC);
    batches.push(batchSize);
    remainingBlocks -= batchSize;
  }
  return batches;
}

export async function createRegtestChainFollower(options: {
  config: Record<string, any>;
  rpcUrl: string;
  cookiePath: string;
  startHeight: number;
}) {
  const realValidatorPath = await realpath(validator);
  const coreStatePath = resolve(realValidatorPath, '../packages/zsat-core/src/state/market-chain-state.mjs');
  const [{ createMarketChainState }, nodeApi, formalCallbacks] = await Promise.all([
    import(coreStatePath),
    import(`${validator}/node-api/bitcoind-rpc.mjs`),
    import(`${validator}/src/formal-replay-callbacks.mjs`),
  ]);
  const [blockSourceModule, followerModule] = await Promise.all([
    import(`${validator}/node-api/bitcoind-block-source.mjs`),
    import(`${validator}/node-api/chain-follower.mjs`),
  ]);
  const rpc = nodeApi.createBitcoindRpc({ url: options.rpcUrl, credentialsPath: options.cookiePath });
  const genesisHash = await rpc.getBlockHash(0);
  const chainState = await createMarketChainState({
    config: options.config,
    claimAware: true,
    startHeight: options.startHeight,
    ...formalCallbacks.createFormalReplayCallbacks(options.config),
  });
  const checkpointHash = options.startHeight > 0 ? await rpc.getBlockHash(options.startHeight - 1) : null;
  const follower = followerModule.createChainFollower({
    chainState,
    blockSource: blockSourceModule.createBitcoindBlockSource({ rpc, genesisHash }),
    checkpointHash,
  });
  return follower;
}

export type RegtestMiningBatch = {
  height: number;
  generateMs: number;
  followerWaitMs: number;
};

export function recordRegtestMiningBatch(height: number, startedAt: number, generatedAt: number,
  followerCaughtUpAt: number): RegtestMiningBatch {
  if (!Number.isSafeInteger(height) || height < 0 || generatedAt < startedAt || followerCaughtUpAt < generatedAt) {
    throw new RangeError('invalid regtest mining batch timing');
  }
  return { height, generateMs: generatedAt - startedAt, followerWaitMs: followerCaughtUpAt - generatedAt };
}
