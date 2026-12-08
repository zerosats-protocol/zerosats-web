// Next-version item 5: a read that failed because the nodes disagree (a pause until they agree, not a failed read):
// the note tree root (agreed-note-root.ts), or the chain digests or state roots of the full check
// (node-data-source.ts). The Claim page says so instead of that the records could not be read.
const DISAGREEMENT_CODES = new Set(['NOTE_ROOT_NOT_AGREED', 'NODE_DISAGREEMENT', 'NODE_STATE_ROOT_MISMATCH']);

export function isNodesDisagreement(error: unknown): boolean {
  return DISAGREEMENT_CODES.has(String((error as { code?: unknown } | null)?.code));
}

// The message the Claim page shows for records it could not read.
export function recordsReadFailureKey(error: unknown): string {
  return isNodesDisagreement(error) ? 'errors.nodesDisagree' : 'errors.noteScanUnavailable';
}
