import { mintParameters, mintPaymentQuote, mintStageView } from '../node/network-params';

// The active network's stage table and share counts come from validator mint parameters.
const activeNetworkParameters = mintParameters();

export function getMintPricing(soldShares: number, requestedShares: number) {
  const stageView = mintStageView(soldShares);
  const mintCostSats = mintPaymentQuote(requestedShares, soldShares);
  const currentStage = stageView.stages[stageView.currentStage - 1];
  const nextStage = stageView.stages[stageView.currentStage];
  const remainingShares = Math.max(0, activeNetworkParameters.stageShares - stageView.soldInCurrentStage);

  return {
    stageView,
    currentStage,
    nextStage,
    remainingShares,
    stageShares: activeNetworkParameters.stageShares,
    totalShares: activeNetworkParameters.totalShares,
    mintCostSats,
    voucherWalletAddress: activeNetworkParameters.voucherPoolAddress,
    // Where a MINT pays its shares: the treasury, as consensus requires (config.mint.treasury_script, from this
    // address). The confirmation showed the no-referrer payout address here since 2026-11-02 while every MINT paid
    // the treasury (M1, Fable review round 3, 2026-11-25).
    treasuryAddress: activeNetworkParameters.treasuryAddress,
  };
}

export function getMintRaisedSats(soldShares: number): bigint {
  return mintPaymentQuote(soldShares, 0);
}
