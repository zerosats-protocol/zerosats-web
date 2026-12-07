import { computeNoteTreeRoot } from 'zerosats-validator/consensus/browser';

// The validator's Poseidon note-tree root of a list of leaves, for building /notes/scan test blocks.
export async function noteTreeRoot(leaves: readonly string[]): Promise<string> {
  return String(await computeNoteTreeRoot([...leaves]));
}
