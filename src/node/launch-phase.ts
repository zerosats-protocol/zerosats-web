// A network with mainnet's rules launches in two phases (validator params/launch-phase.mjs). Phase one opens MINT and
// referrer registration; every other transaction type waits for phase two, whose height a later release sets. Nodes
// report where the chain stands in /status.launchPhase. The library refuses to build a phase two transaction until both
// its own opening height and the node say it is open (PHASE_TWO_NOT_OPEN); this module only decides what pages show.
import { hasMainnetRules } from './network-kind';
import type { ZsatNetwork } from './network';

export interface LaunchPhaseView {
  phaseTwoOpeningHeight: number | null;
  openAtNextBlock: boolean;
}

// A missing or malformed field reads as null: phase two then stays closed.
export function readLaunchPhase(value: unknown): LaunchPhaseView | null {
  if (!value || typeof value !== 'object') return null;
  const { phaseTwoOpeningHeight: height, openAtNextBlock } = value as Record<string, unknown>;
  if (typeof openAtNextBlock !== 'boolean') return null;
  if (height !== null && !(Number.isSafeInteger(height) && Number(height) > 0)) return null;
  return { phaseTwoOpeningHeight: height as number | null, openAtNextBlock: openAtNextBlock && height !== null };
}

export function isPhaseTwoOpen(network: ZsatNetwork, launchPhase: LaunchPhaseView | null | undefined): boolean {
  return !hasMainnetRules(network) || launchPhase?.openAtNextBlock === true;
}
