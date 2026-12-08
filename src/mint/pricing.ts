import { ACTIVE_NETWORK } from '../node/network';
import { mintParameters, mintPaymentQuote, mintStageView } from '../node/network-params';
import type { MintReferralMode } from './referral-mode';

// The active network's stage table and share counts come from validator mint parameters.
const activeNetworkParameters = mintParameters();

// mode: the MINT referral mode the nodes run (snapshot.mintReferralMode); without it, the network's own.
export function getMintPricing(soldShares: number, requestedShares: number, mode?: MintReferralMode | null) {
  const stageView = mintStageView(soldShares, ACTIVE_NETWORK, mode ?? undefined);
  const mintCostSats = mintPaymentQuote(requestedShares, soldShares, ACTIVE_NETWORK, mode ?? undefined);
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

export function getMintRaisedSats(soldShares: number, mode?: MintReferralMode | null): bigint {
  return mintPaymentQuote(soldShares, 0, ACTIVE_NETWORK, mode ?? undefined);
}
