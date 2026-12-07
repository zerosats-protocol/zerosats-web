import type { NodeUpgradeView } from './node-upgrade';
import { getAgreeingNodesForWallet } from './node-data-source';
import { findAgreedRoot } from './node-pool';

export interface AgreedUpgradeNotice {
  upgrade: Pick<NodeUpgradeView, 'lockedUpgrade' | 'quietPeriod'>;
  height: number;
}

// The rule upgrade notice above every page (UpgradeNotice), from the full check: the locked upgrade and quiet period
// two thirds of the agreeing nodes report alike, at the height they were compared at. One node's /status decided it
// before (B6, Fable review 2026-11-25). null when they do not agree or report none: the notice then shows nothing.
export async function readAgreedUpgradeNotice(): Promise<AgreedUpgradeNotice | null> {
  const { nodes } = await getAgreeingNodesForWallet();
  const agreed = findAgreedRoot(nodes.map((node) => (node.upgrade === null ? null
    : JSON.stringify([node.upgrade.lockedUpgrade, node.upgrade.quietPeriod]))));
  if (typeof agreed !== 'string') return null;
  const [lockedUpgrade, quietPeriod] = JSON.parse(agreed) as [NodeUpgradeView['lockedUpgrade'], boolean];
  return { upgrade: { lockedUpgrade, quietPeriod }, height: Math.min(...nodes.map((node) => node.height)) };
}
