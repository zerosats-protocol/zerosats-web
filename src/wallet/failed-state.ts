import type { MintReferralOutcome, TransactionState } from '../api/types';
import { getWalletErrorMessageKey, getWalletErrorMessageValues } from './error-message-key';
import { isMintReferralStop } from './mint-referral-btc';
import { spendFailureCode } from './pending-note-spends';
import { sentMarkOf } from './sent-transaction-error';

// A wallet that the user declined to sign with reports a numeric 4001 (EIP-1193 style: UniSat, OKX), or a message
// naming the rejection. Errors that carry one of our own string codes keep it.
export function walletRejectionCode(error: unknown): 'WALLET_REQUEST_REJECTED' | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (code === 4001 || code === '4001' || code === 'ACTION_REJECTED') return 'WALLET_REQUEST_REJECTED';
  if (typeof code === 'string' && code !== '') return undefined;
  return typeof message === 'string' && /\buser (?:rejected|denied|cancell?ed|declined)\b/i.test(message)
    ? 'WALLET_REQUEST_REJECTED' : undefined;
}

// Next-version item 4: what the failure page shows under its message: an error's own detail; and for a failure that
// falls back on the generic TRANSACTION_NOT_SENT copy, the error's message, so the page still says what went wrong.
// At most MAX_DETAIL_CHARS.
const MAX_DETAIL_CHARS = 300;
function failureDetail(error: unknown, generic: boolean): string | undefined {
  const { detail, message } = (typeof error === 'object' && error !== null ? error : {}) as
    { detail?: unknown; message?: unknown };
  const text = typeof detail === 'string' && detail !== '' ? detail
    : !generic ? '' : typeof message === 'string' ? message : typeof error === 'string' ? error : '';
  return text === '' ? undefined : text.length > MAX_DETAIL_CHARS ? `${text.slice(0, MAX_DETAIL_CHARS - 1)}…` : text;
}

export function failedState(error: unknown): TransactionState {
  const rawCode = walletRejectionCode(error) ?? (error as { code?: string }).code;
  const code = rawCode === undefined ? undefined : spendFailureCode(rawCode);
  // An error without a code has no copy of its own: the page shows the generic message, the console keeps the cause.
  if (code === undefined) console.error('Transaction not sent:', error);
  const generic = code === undefined || code === 'TRANSACTION_NOT_SENT' || getWalletErrorMessageKey(code) === undefined;
  // INSUFFICIENT_FUNDS names what is missing: a number from the validator's builders, a decimal string from our own.
  const shortfall = (error as { shortfallSats?: unknown }).shortfallSats;
  const shortfallSats = typeof shortfall === 'number' && Number.isSafeInteger(shortfall) && shortfall > 0
    ? String(shortfall) : typeof shortfall === 'string' && /^[1-9][0-9]{0,15}$/.test(shortfall) ? shortfall : undefined;
  const minimumSats = (error as { minimumSats?: unknown }).minimumSats;
  const state = failedReason(code ?? 'TRANSACTION_NOT_SENT', failureDetail(error, generic), shortfallSats,
    typeof minimumSats === 'string' && /^[1-9][0-9]{0,15}$/.test(minimumSats) ? minimumSats : undefined);
  const { relayRetry: retry, mintReferral } = error as { relayRetry?: { nodeUrl: string; quoteId: string };
    mintReferral?: MintReferralOutcome };
  if (state.status !== 'failed') return state;
  // Sent, or partly: the usual text (most often "not sent, try again") would have the user pay twice. No clear answer
  // ('maybe'): a code with its own copy keeps it, such as a node that refuses because it is still syncing.
  const mark = sentMarkOf(error);
  if (mark && (mark.sent !== 'maybe' || generic)) {
    Object.assign(state, mark);
    // The notice leaves the code out (TransactionStatus.tsx).
    console.error('Not seen to confirm:', state.reason.code);
    state.reason.messageKey = mark.sent === 'yes' ? 'errors.sentNotConfirmed' : 'errors.maybeSent';
    delete state.reason.values;
  }
  return { ...state, ...(retry ? { relayRetry: retry } : {}), ...(mintReferral ? { mintReferral } : {}),
    ...(!state.sent && isMintReferralStop(error) ? { mintReferralStop: true } : {}) };
}

function failedReason(code: string, detail?: string, shortfallSats?: string, minimumSats?: string): TransactionState {
  // An insufficient balance names how much is missing when the builder inputs allow it.
  const messageKey = code === 'INSUFFICIENT_FUNDS' && shortfallSats !== undefined
    ? 'errors.insufficientFundsShort'
    : getWalletErrorMessageKey(code) ?? 'errors.transactionNotSent';
  return { status: 'failed', reason: {
    code,
    messageKey,
    ...(detail ? { detail } : {}),
    ...(shortfallSats !== undefined ? { values: { shortfallSats } } : {}),
    ...(minimumSats !== undefined ? { values: { minimumSats: Number(minimumSats).toLocaleString('en') } } : {}),
    ...(getWalletErrorMessageValues(code) ? { values: getWalletErrorMessageValues(code) } : {}),
  } };
}
