// The notes a new transaction of this wallet may spend, with the scan cursor they come from. Every flow that selects
// notes starts here, so LIST, TRANSFER, STAKE and the voucher transfers all spend from the notes the balance adds up,
// proven against a note tree root the agreeing nodes report (agreed-note-root.ts). The notes a step then selects are
// proven unspent where every flow resolves them, just before building (resolveSelectedInputs).
import { readNodeWalletSpendState } from '../api/node-wallet-balance';
import { requireAgreedNoteRoot } from './agreed-note-root';
import { loadPendingNoteSpends, spendableNotes } from './pending-note-spends';
import type { ScanCursor, ScannedNote } from './scan-cursor';

export async function readSpendableWalletNotes(
  wallet: { ownerPk: string; seed: string },
): Promise<{ cursor: ScanCursor; notes: ScannedNote[] }> {
  const { cursor, availableCommitments } = await readNodeWalletSpendState();
  await requireAgreedNoteRoot(cursor);
  await loadPendingNoteSpends(wallet, cursor.notes);
  return { cursor, notes: spendableNotes(cursor.notes, availableCommitments) };
}
