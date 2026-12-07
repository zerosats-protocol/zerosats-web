import { ACTIVE_NETWORK } from '../node/network';
import { mintParameters } from '../node/network-params';
import { getAgreeingNodesForWallet } from './node-data-source';
import { findAgreedRoot, type CheckedNode } from './node-pool';
import { upgradeGuardianEnd } from './node-upgrade-proposals';
import type { ApiUpgradeStatus } from './types';
import { agreeOnUpgradeProposals } from './upgrade-proposal-agreement';

// The status page's rule upgrade section (StatusUpgradeSection), from the full check: it waits for every node, so a
// fast node cannot be the only one compared. The proposals are those two thirds of the agreeing nodes report alike;
// the height is the one their state roots were compared at; the guardian end comes from the mint start and close that
// two thirds of them report alike (Fable review 2026-11-25, C6 and B6). Loaded with the status page only.
export async function getNodeUpgradeStatus(): Promise<ApiUpgradeStatus> {
  const { nodes } = await getAgreeingNodesForWallet();
  return {
    proposals: agreeOnUpgradeProposals(nodes.map((node) => node.upgrade?.proposalList ?? null)),
    height: Math.min(...nodes.map((node) => node.height)),
    guardianEndHeight: await agreedGuardianEnd(nodes),
  };
}

async function agreedGuardianEnd(nodes: readonly CheckedNode[]): Promise<number | null> {
  const reports = await Promise.all(nodes.map(async (node) => {
    const stage = await node.client.mintStage().catch(() => null);
    return stage === null ? null : JSON.stringify([node.mintStartHeight, stage.mintCloseHeight ?? null]);
  }));
  const agreed = findAgreedRoot(reports);
  if (typeof agreed !== 'string') return null;
  const [startHeight, closeHeight] = JSON.parse(agreed) as [number | null, number | null];
  return upgradeGuardianEnd(ACTIVE_NETWORK, {
    startHeight, closeHeight, durationBlocks: mintParameters().durationBlocks,
  });
}
