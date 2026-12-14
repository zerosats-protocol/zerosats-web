// What is known about the transactions of a step that failed: 'yes', the node took all of them; 'partly', it took the
// first (the commit) and not the rest; 'maybe', it gave no clear answer. An error without this mark came before the
// broadcast or was the node's refusal. failedState reads it, so the page never says "not sent" for a sent transaction.
export type SentState = 'yes' | 'partly' | 'maybe';
export interface SentMark { sent: SentState; txid?: string }

export function markSent(error: unknown, sent: SentState, txid?: string): Error {
  const marked = error instanceof Error ? error : new Error(String(error));
  return Object.assign(marked, { sentMark: { sent, ...(txid ? { txid } : {}) } satisfies SentMark });
}

export function sentMarkOf(error: unknown): SentMark | undefined {
  return (error as { sentMark?: SentMark } | null | undefined)?.sentMark;
}

// Runs what follows the broadcast of txid: whatever fails in it, the transaction was sent.
export async function afterSent<T>(txid: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw markSent(error, 'yes', txid);
  }
}
