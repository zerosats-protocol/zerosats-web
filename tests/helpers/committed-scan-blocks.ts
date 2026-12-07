import { getStateRootV2GroupNames, notesGroupRootV2, stateRootV2FromGroupRoots } from 'zerosats-validator/consensus';
import {
  appendWalletNoteTreeBlock, createWalletNoteTree, exportWalletNoteTree,
} from 'zerosats-validator/wallet-browser';
import { noteTreeRoot } from './note-tree-root';

// /notes/scan test blocks the validator's scanner accepts with its committed-root checks on (scan v2 item 9): each
// block's stateRoot commits to its noteRoot through the state root's notes group, and it carries the note tree's
// frontier and root before it, and one commitment record per new leaf, as a node serves them.
export interface CommittedBlockSpec {
  height: number;
  hash?: string;
  // The leaves of every block before this one, then this block's own.
  leavesBefore?: readonly string[];
  leaves?: readonly string[];
  // A different noteRoot than the leaves give (a node lying about it); the stateRoot still commits to it.
  noteRoot?: string;
  // Fields to set on the block as given (records of the leaves, payloads, nullifiers, ...).
  extra?: Record<string, unknown>;
}

const roots = new Map<string, Promise<string>>();
const rootOf = (leaves: readonly string[]) => {
  const key = leaves.join(',');
  if (!roots.has(key)) roots.set(key, noteTreeRoot(leaves));
  return roots.get(key)!;
};

async function frontierOf(leaves: readonly string[]) {
  if (leaves.length === 0) return exportWalletNoteTree(createWalletNoteTree()).frontier;
  const tree = await appendWalletNoteTreeBlock(createWalletNoteTree(), { height: 0, firstLeafIndex: 0,
    leafCount: leaves.length, leaves: [...leaves], noteRoot: await rootOf(leaves) }, { track: new Set() });
  return exportWalletNoteTree(tree).frontier;
}

export function committedStateRoot(noteRoot: string): { stateRoot: string; stateRootGroupRoots: Record<string, string> } {
  const stateRootGroupRoots = Object.fromEntries(getStateRootV2GroupNames().map((name) => [name,
    name === 'notes' ? notesGroupRootV2(noteRoot) : '00'.repeat(32)]));
  return { stateRoot: stateRootV2FromGroupRoots(stateRootGroupRoots), stateRootGroupRoots };
}

export async function committedBlock(spec: CommittedBlockSpec): Promise<Record<string, unknown>> {
  const before = spec.leavesBefore ?? [];
  const leaves = spec.leaves ?? [];
  const noteRoot = spec.noteRoot ?? await rootOf([...before, ...leaves]);
  return {
    height: spec.height,
    hash: spec.hash ?? spec.height.toString(16).padStart(64, '0'),
    ...committedStateRoot(noteRoot),
    firstLeafIndex: before.length,
    frontier: await frontierOf(before),
    previousNoteRoot: await rootOf(before),
    leafCount: leaves.length,
    leaves: [...leaves],
    newCommitments: leaves.map((commitment, offset) => ({ leafIndex: before.length + offset, commitment,
      txid: null, type: 'TRANSFER' })),
    noteRoot,
    payloads: [], refunds: [], nullifiers: [], mints: [], claims: [],
    ...spec.extra,
  };
}

// Consecutive blocks from `fromHeight`, `leavesAt(height)` giving each block's new leaves (none by default).
export async function committedChain(fromHeight: number, toHeight: number,
  options: { hashOf?: (height: number) => string; leavesAt?: (height: number) => readonly string[];
    leavesBefore?: readonly string[] } = {}): Promise<Record<string, unknown>[]> {
  const blocks = [];
  const before = [...options.leavesBefore ?? []];
  for (let height = fromHeight; height <= toHeight; height += 1) {
    const leaves = options.leavesAt?.(height) ?? [];
    blocks.push(await committedBlock({ height, hash: options.hashOf?.(height), leavesBefore: [...before], leaves }));
    before.push(...leaves);
  }
  return blocks;
}
