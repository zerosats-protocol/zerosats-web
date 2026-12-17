import { useEffect, useRef } from 'preact/hooks';
import type { TransactionState, TransactionSummary } from '../api';
import type { Locale } from '../i18n';
import type { Translator } from '../pages/page-types';
import { TransactionStatus } from './TransactionStatus';
import { TransactionSummaryDialog } from './TransactionSummaryDialog';

export const TRANSACTION_SUCCESS_DISMISS_MS = 5_000;

export function scheduleTransactionStatusDismiss(
  status: TransactionState['status'],
  onDismiss: () => void,
): (() => void) | undefined {
  if (status !== 'confirmed') return undefined;
  const timeout = globalThis.setTimeout(onDismiss, TRANSACTION_SUCCESS_DISMISS_MS);
  return () => globalThis.clearTimeout(timeout);
}

interface TransactionOverlaysProps {
  state: TransactionState | null;
  pending: TransactionSummary | null;
  locale: Locale;
  t: Translator;
  onCancel: () => void;
  onConfirm: () => void;
  onDismissStatus: () => void;
  onRefreshQuote?: () => void;
  onBuyVouchers?: () => void;
  onSwitchSemi?: () => void;
  onWithoutReferral?: () => void;
  onRetryReveal?: () => void;
}

export function TransactionOverlays(props: TransactionOverlaysProps) {
  const {
    state, pending, locale, t, onCancel, onConfirm, onDismissStatus, onRefreshQuote,
    onBuyVouchers, onSwitchSemi, onRetryReveal, onWithoutReferral,
  } = props;
  // App clears the state before each transaction, so this records whether the current one has reported a proof.
  const sawProof = useRef(false);
  const lastActiveStep = useRef<'proving' | 'signed' | 'mempool'>('proving');
  if (!state) sawProof.current = false;
  else if (state.status === 'proving') sawProof.current = true;
  if (!state) lastActiveStep.current = 'proving';
  else if (state.status !== 'failed' && state.status !== 'confirmed') lastActiveStep.current = state.status;

  useEffect(() => {
    // A MINT that bought less than was confirmed stays until the user closes it.
    if (!state || ('mintShortfall' in state && state.mintShortfall)) return undefined;
    return scheduleTransactionStatusDismiss(state.status, onDismissStatus);
  }, [state, onDismissStatus]);

  return <>
    {state && <div class="transaction-toast">
      <button
        class="transaction-toast-close"
        type="button"
        aria-label={t('transaction.dismissStatus')}
        onClick={onDismissStatus}
      >×</button>
      <TransactionStatus state={state} locale={locale} t={t} includesProof={sawProof.current}
        failedStep={lastActiveStep.current} onRetryReveal={onRetryReveal} />
    </div>}
    {pending && <TransactionSummaryDialog
      summary={pending}
      locale={locale}
      t={t}
      onCancel={onCancel}
      onConfirm={onConfirm}
      onRefreshQuote={onRefreshQuote}
      onBuyVouchers={onBuyVouchers}
      onSwitchSemi={onSwitchSemi}
      onWithoutReferral={onWithoutReferral}
    />}
  </>;
}
