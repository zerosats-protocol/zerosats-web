export interface OrphanRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

export interface CharacterRect {
  character: string;
  rect: OrphanRect | null;
}

export interface OrphanLine {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  rects: OrphanRect[];
  characters: string[];
}

export type OrphanReason = 'measure-error' | 'orphan-cjk' | 'orphan-word' | 'short-line';

export function groupRectsIntoLines(characterRects: CharacterRect[]): OrphanLine[];
export function checkOrphanLine(input: {
  lastLineText: string;
  lastLineWidth: number;
  contentWidth: number;
}): { failed: boolean; reason: OrphanReason | null };
