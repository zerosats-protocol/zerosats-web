import type { MintStartState } from './mint-start';

export function isMintLocked(
  nodeDataSource: boolean,
  mintClosed: boolean,
  startStatus: MintStartState['status'],
): boolean {
  return nodeDataSource && (mintClosed || startStatus !== 'open');
}

export function canSubmitMint(
  mintLocked: boolean,
  networkFeeSats: bigint | null,
  mintReferralError: string,
): boolean {
  return !mintLocked && networkFeeSats !== null && !mintReferralError;
}
