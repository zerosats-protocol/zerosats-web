// The mock node's status view. Kept apart from mock-snapshots.ts because it reads the build's network parameters
// (a Vite virtual module), which the E2E runner that imports mock-snapshots cannot load.
import { protocolDestinations } from 'zerosats-validator/consensus/browser';
import networkParams from 'virtual:zsat-network-params';
import { ACTIVE_NETWORK } from '../node/network';

const mockUnstakeDelay = mockUnstakeDelayBlocks();
const mockUnstakingStake = makeMockUnstakingStake(mockUnstakeDelay);

export const mockStatusView = {
  config: {
    protocol: { network: ACTIVE_NETWORK },
    mint: { treasury_script: protocolDestinations(ACTIVE_NETWORK).treasuryScriptHex },
    market: { no_referrer_payout_script: protocolDestinations(ACTIVE_NETWORK).noReferrerPayoutScriptHex },
    ...(mockUnstakeDelay === null ? {} : {
      nodes: { unstake_delay_blocks: mockUnstakeDelay },
    }),
  },
  nodes: {
    stakes: mockUnstakingStake ? [mockUnstakingStake] : [],
  },
};

function makeMockUnstakingStake(delayBlocks: number | null) {
  if (delayBlocks === null) return null;
  return {
    stakeTxid: 'mock-stake',
    nodeSignPk: 'mock-node-sign-key',
    unstakeRefundPk: 'mock-unstake-refund-key',
    unstakeRequestedHeight: 840_344,
    unlockHeight: 840_344 + delayBlocks,
  };
}

function mockUnstakeDelayBlocks(): number | null {
  const config = networkParams?.config as { nodes?: { unstake_delay_blocks?: unknown } } | undefined;
  const delayBlocks = config?.nodes?.unstake_delay_blocks;
  return Number.isSafeInteger(delayBlocks) && typeof delayBlocks === 'number' && delayBlocks > 0 ? delayBlocks : null;
}

