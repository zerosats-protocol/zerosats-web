import { mintParameters } from './network-params';
import { ESTIMATED_MINUTES_PER_BLOCK } from '../mint/mint-start';

// The active network's MINT window (12,096 blocks; 144 on signet).
export const MINT_WINDOW_BLOCKS = mintParameters().durationBlocks;
const ESTIMATED_SECONDS_PER_BLOCK = ESTIMATED_MINUTES_PER_BLOCK * 60;
const SECONDS_PER_DAY = 24 * 60 * 60;
export interface MintProgressInput {
  mintedShares: number;
  totalShares: number;
  mintStartHeight: number | null;
  height: number;
}

export function getMintProgress(input: MintProgressInput) {
  if (input.mintStartHeight === null) {
    return {
      soldPercent: input.totalShares > 0
        ? Math.min(100, Math.round(input.mintedShares / input.totalShares * 100))
        : 100,
      elapsedBlocks: null,
      remainingBlocks: null,
      remainingDays: null,
      timePercent: null,
    };
  }
  const elapsedBlocks = Math.max(0, input.height - input.mintStartHeight);
  const remainingBlocks = Math.max(0, MINT_WINDOW_BLOCKS - elapsedBlocks);
  return {
    soldPercent: input.totalShares > 0 ? Math.min(100, Math.round(input.mintedShares / input.totalShares * 100)) : 100,
    elapsedBlocks: Math.min(MINT_WINDOW_BLOCKS, elapsedBlocks),
    remainingBlocks,
    remainingDays: estimateRemainingDays(remainingBlocks),
    timePercent: Math.min(100, Math.round(elapsedBlocks / MINT_WINDOW_BLOCKS * 100)),
  };
}

export function estimateRemainingDays(remainingBlocks: number): number {
  // Display-only calendar estimate based on the approximate Bitcoin block interval.
  return Math.ceil((remainingBlocks * ESTIMATED_SECONDS_PER_BLOCK) / SECONDS_PER_DAY);
}
