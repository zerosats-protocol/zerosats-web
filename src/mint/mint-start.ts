export type MintStartState =
  | { status: 'unannounced' }
  | { status: 'waiting'; blocksLeft: number }
  | { status: 'open' };

// Display-only estimate based on the approximate Bitcoin block interval.
export const ESTIMATED_MINUTES_PER_BLOCK = 10;

export function mintStartState(startHeight: number | null | undefined, tipHeight: number): MintStartState {
  if (startHeight === null || startHeight === undefined) return { status: 'unannounced' };
  const blocksLeft = startHeight - (tipHeight + 1);
  if (blocksLeft <= 0) return { status: 'open' };
  return { status: 'waiting', blocksLeft };
}

// A MINT built at the close height can only confirm after it, so the tip reaching the close height ends minting.
export function mintEnded(tipHeight: number, closeHeight: number | null, soldShares: number, totalShares: number) {
  return soldShares >= totalShares || (closeHeight !== null && tipHeight >= closeHeight);
}

export function mintWindowEndHeight(startHeight: number | null, durationBlocks: number): number | null {
  return startHeight === null ? null : startHeight + durationBlocks;
}

// A readable approximate wait: minutes up to two hours, then hours up to two days, then days (whole units, rounded).
export function approximateWait(minutes: number): { unit: 'minutes' | 'hours' | 'days'; value: number } {
  if (minutes < 120) return { unit: 'minutes', value: minutes };
  if (minutes < 48 * 60) return { unit: 'hours', value: Math.round(minutes / 60) };
  return { unit: 'days', value: Math.round(minutes / (24 * 60)) };
}

// The line shown while a healthy node waits for the mint start height: the start (from the validator's parameters),
// the blocks still to come and about how many hours that is. Without a known start the node is only said to sync.
export function waitingForStartMessage(
  tipHeight: number | null,
  startHeight: number | null,
): [string, Record<string, string>] {
  if (tipHeight === null || startHeight === null) return ['network.nodeSyncing', {}];
  const blocks = Math.max(1, startHeight - (tipHeight + 1));
  return ['network.nodeWaitingForStart', {
    start: String(startHeight),
    blocks: String(blocks),
    hours: String(Math.ceil(blocks * ESTIMATED_MINUTES_PER_BLOCK / 60)),
  }];
}

// Whether the Mint tab is hidden. In nodes mode the snapshot is only a sample until the first node answer, and the
// sample describes a finished mint: until real data arrives the tab stays, so a visitor sees the waiting or
// connecting line instead of a missing Mint entry.
export function isMintTabClosed(input: {
  nodesMode: boolean;
  hasNodeData: boolean;
  stage: string;
  height: number;
  closeHeight: number | null;
  soldShares: number;
  totalShares: number;
}): boolean {
  if (!input.nodesMode) return input.stage !== 'mint';
  return input.hasNodeData && mintEnded(input.height, input.closeHeight, input.soldShares, input.totalShares);
}
