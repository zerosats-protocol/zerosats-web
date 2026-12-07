import type { ScannedNote } from './scan-cursor';

export function selectStakeNotes(
  walletBrowser: { selectNotes(input: { notes: readonly ScannedNote[]; amountAtomic: bigint }): StakePlan },
  notes: readonly ScannedNote[],
  amountAtomic: bigint,
) {
  return walletBrowser.selectNotes({ notes, amountAtomic });
}

export type StakePlan = {
  step: 'MERGE' | 'SPEND';
  stepsAfterThis: number;
  inputs: Array<Record<string, unknown>>;
};
