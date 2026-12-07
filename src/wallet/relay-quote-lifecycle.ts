import type { TransactionSummary } from '../api/types';
import { ACTIVE_NETWORK } from '../node/network';
import { relayQuoteExpired } from './relay-quote-state';

// Cancelling a quote loads its code then, not with the first screen (entry budget, CTO 2026-11-25).
type CancelArgs = Parameters<typeof import('../api/relay-cancel-quote').cancelUnusedRelayQuote>[0];
export async function cancelRelayQuote(args: CancelArgs) {
  const { cancelUnusedRelayQuote } = await import('../api/relay-cancel-quote');
  return await cancelUnusedRelayQuote(args);
}

// nodeReleased: the node itself has just answered QUOTE_EXPIRED for this quote (it expires quotes by block height
// too, so this page's clock may still call the quote live); it then no longer holds anything to cancel.
export async function releaseUnusedQuote(summary: TransactionSummary, nodeReleased = false): Promise<void> {
  if (!summary.transferRelayQuote || !summary.transferRelayNodeUrl) return;
  const expired = relayQuoteExpired(summary.transferRelayExpiresAt ?? 0, Date.now());
  try {
    await cancelRelayQuote({ nodeUrl: summary.transferRelayNodeUrl,
      network: ACTIVE_NETWORK, quoteId: summary.transferRelayQuote.quoteId });
  } catch (error) {
    // A locally expired quote may already have been released by the node's timer.
    if ((expired || nodeReleased) && (error as { code?: unknown }).code === 'QUOTE_NOT_CANCELLABLE') return;
    throw error;
  }
}

// Whether the confirmation dialog may close although the node did not confirm the release of its quote. An expired
// quote is released by the node's own timer. For a live quote the first failure is shown and the dialog stays, so the
// user knows the notes stay reserved until the quote runs out; a second cancel of the same quote closes it.
export function mayCloseWithoutRelease(
  summary: TransactionSummary, failedBeforeQuoteId: string | null, nowMs: number,
): boolean {
  const quoteId = summary.transferRelayQuote?.quoteId;
  return relayQuoteExpired(summary.transferRelayExpiresAt ?? 0, nowMs)
    || (quoteId !== undefined && quoteId === failedBeforeQuoteId);
}

async function cancelAfterFailure(quoteId: string, nodeUrl: string, failure: unknown): Promise<void> {
  try {
    await cancelRelayQuote({ nodeUrl, network: ACTIVE_NETWORK, quoteId });
  } catch (cancelError) {
    // The failed cleanup must stop a retry, but keep the original failure for diagnosis.
    if (cancelError instanceof Error) Object.assign(cancelError, { cause: failure });
    throw cancelError;
  }
}

export async function afterQuoteOrCancel<T>(
  quoteId: string, nodeUrl: string, action: () => Promise<T>,
): Promise<T> {
  try {
    return await action();
  } catch (error) {
    await cancelAfterFailure(quoteId, nodeUrl, error);
    throw error;
  }
}

// For the steps of a confirmed full-privacy transfer that run before submitRelayedTransaction. A failure there means
// the node never received the transaction, so the quote is cancelled at once instead of holding the notes' nullifiers
// until the node's quote TTL (a new quote for them would get NULLIFIER_ALREADY_RESERVED). QUOTE_EXPIRED is not
// cancelled here: the transaction flow refreshes an expired quote, and the refresh releases it (releaseUnusedQuote).
// The submission and everything after it must not use this: a failed submission keeps its quote for relayRetry.
export async function beforeSubmitOrCancel<T>(
  quoteId: string, nodeUrl: string, action: () => Promise<T>,
): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (errorCode(error) !== 'QUOTE_EXPIRED') {
      try {
        await cancelAfterFailure(quoteId, nodeUrl, error);
      } catch (cancelError) {
        // The node no longer holds the quote (its own TTL ran out, e.g. with this clock behind the node's), so there
        // is nothing left to release and the original failure is the one to report.
        if (errorCode(cancelError) !== 'QUOTE_NOT_CANCELLABLE') throw cancelError;
      }
    }
    throw error;
  }
}

function errorCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
}
