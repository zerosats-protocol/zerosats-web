import type { ScannedNote } from './scan-cursor';

// The validator's scan recognizes a BUY note by deriving its one-time key from a public key index and recomputing
// the commitment, and reports that index on the note. Keep it as the note's spend key index so a later LIST or
// TRANSFER can derive the same key. The index is never looked up in the node's records here: a node could add a
// record with an index of its choosing. A BUY note owned by the wallet identity key carries no index.
export function attachBuySpendKeyIndexes(notes: readonly ScannedNote[]): ScannedNote[] {
  return notes.map((note) => {
    const index = note.buyerKeyIndex;
    if (note.kind !== 'BUY' || typeof index !== 'string' || !/^(0|[1-9][0-9]*)$/.test(index)) return note;
    return { ...note, spendKeyIndex: index };
  });
}
