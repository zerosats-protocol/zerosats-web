import type { TransactionState } from '../api';
import type { TransactionOperationStep } from '../api/types';
import type { Locale } from '../i18n';
import type { Translator } from '../pages/page-types';
import { explorerTxUrl } from '../format/explorer-tx-url';
import { ACTIVE_NETWORK } from '../node/network';
import { CopyableSensitiveIdentifier } from './CopyableSensitiveIdentifier';
import { MintReferralShortfall } from './MintReferralShortfall';
import { TermExplanation } from './TermExplanation';
import { LogoMark } from './LogoMark';

export const TRANSACTION_PROGRESS_STEPS = ['proving', 'signed', 'mempool', 'confirmed'] as const;

export function transactionStepMessageKey(step: typeof TRANSACTION_PROGRESS_STEPS[number], current: boolean): string {
  if (step === 'proving') return current ? 'transaction.generatingProof' : 'transaction.proofGenerated';
  return `transaction.${step}`;
}

// MINT and voucher purchases sign and broadcast without a proof, so the proof step is listed only for a flow that
// produced one.
export function transactionProgress(status: Exclude<TransactionState['status'], 'failed'>, includesProof = true) {
  const steps = TRANSACTION_PROGRESS_STEPS.filter((step) => includesProof || step !== 'proving');
  const currentIndex = steps.indexOf(status);
  return steps.map((step, index) => ({
    step,
    current: index === currentIndex,
    complete: index < currentIndex || (status === 'confirmed' && index === currentIndex),
  }));
}

// What was done before a flow stopped. The steps after it are left out: a grey "Confirmed" reads as if it had happened.
export function completedSteps(
  failedStep: Exclude<TransactionState['status'], 'failed' | 'confirmed'>,
  includesProof = true,
) {
  const reached = !includesProof && failedStep === 'proving' ? 'signed' : failedStep;
  return transactionProgress(reached, includesProof).filter(({ complete }) => complete).map(({ step }) => step);
}

// Codes that stop a flow before anything was proved or signed: the step it stopped at did not fail, it waits. Its
// label says so instead of "not completed" (retest 2026-11-22: "Generate proof failed" was shown for notes held by an
// unconfirmed transaction, before any proof had started).
const WAITING_STEP_KEYS: Readonly<Record<string, string>> = {
  NOTES_PENDING_CONFIRMATION: 'transaction.notesHeldStep',
};

// The line under the progress of one transaction in a multi-transaction operation.
const OPERATION_STEP_KEYS: Readonly<Record<TransactionOperationStep['kind'], string>> = {
  merge: 'transaction.transferStepMerge',
  spend: 'transaction.transferStepSpend',
  cancel: 'transaction.cancelStep',
};

// "Signed" is reported only once the node took the transactions, so a flow that stopped before may have stopped at the
// proof, at the wallet's signature or at the node's refusal. The label claims no more; the reason is below it.
export function failedStepLabel(
  step: Exclude<TransactionState['status'], 'failed' | 'confirmed'>,
  reasonCode: string,
  t: Translator,
): { label: string; waiting: boolean } {
  const waitingKey = WAITING_STEP_KEYS[reasonCode];
  if (waitingKey !== undefined) return { label: t(waitingKey), waiting: true };
  const stepName = t(step === 'mempool' ? 'transaction.sendStep' : 'transaction.signAndSendStep');
  return { label: t('transaction.stepNotCompleted', { step: stepName }), waiting: false };
}

function transactionId(txid: string, t: Translator) {
  return <span class="transaction-txid" data-txid={txid} key={txid}>
    <CopyableSensitiveIdentifier value={txid} t={t} href={explorerTxUrl(txid, ACTIVE_NETWORK)}
      copyFailedKey="transaction.txidCopyFailed" />
  </span>;
}

export function TransactionStatus({
  state, locale, t, includesProof = true, failedStep = 'proving', onRetryReveal,
}: {
  state: TransactionState;
  includesProof?: boolean;
  failedStep?: Exclude<TransactionState['status'], 'failed' | 'confirmed'>;
  locale: Locale;
  t: Translator;
  onRetryReveal?: () => void;
}) {
  if (state.status === 'failed') {
    const heading = t(state.sent === 'yes' ? 'transaction.sentNotConfirmed'
      : state.sent ? 'transaction.maybeSent' : 'transaction.failed');
    // Once sent, the heading says so and the step still open is the confirmation.
    const stopped = state.sent ? { label: t('transaction.awaitingConfirmation'), waiting: true }
      : failedStepLabel(failedStep, state.reason.code, t);
    return <div class="transaction-status failed" role="status" aria-live="polite">
      <ol>
        {completedSteps(failedStep, includesProof).map((step) => <li class="complete" key={step}>
          <span aria-hidden="true">✓ </span>{t(transactionStepMessageKey(step, false))}
        </li>)}
        <li class={stopped.waiting ? 'waiting' : 'failed'}>{stopped.label}</li>
      </ol>
      <strong>{heading}</strong>
      {state.afterMerge && <span>{t('transaction.failedAfterMerge')}</span>}
      {state.cancelled && <span>{t('transaction.failedAfterCancels', { total: state.cancelled.total,
        done: state.cancelled.txids.length, next: state.cancelled.txids.length + 1 })}</span>}
      {state.cancelled?.txids.map((txid) => transactionId(txid, t))}
      <span>{t(state.reason.messageKey, state.reason.values)}</span>
      {state.txid && transactionId(state.txid, t)}
      {/* Once sent, the node's own answer ("not found") reads as if the transaction were missing. */}
      {!state.sent && <code class="transaction-reason-code">{state.reason.code}</code>}
      {!state.sent && state.reason.detail && <small>{state.reason.detail}</small>}
      {state.relayRetry && onRetryReveal && <button class="button button-quiet" type="button"
        onClick={onRetryReveal}>{t('transaction.retryReveal')}</button>}
    </div>;
  }
  const operationStep = 'operationStep' in state ? state.operationStep : undefined;
  return <div class="transaction-status" role="status" aria-live="polite">
    <ol>{transactionProgress(state.status, includesProof).map(({ step, current, complete }) => <li
      class={`${current ? 'current' : ''}${complete ? ' complete' : ''}`.trim()}
      aria-current={current ? 'step' : undefined}
      key={step}
    >
      {complete && <span aria-hidden="true">✓ </span>}
      {step === 'proving' && current && <LogoMark className="transaction-proof-spinner" size={16} />}
      {t(transactionStepMessageKey(step, current))}
    </li>)}</ol>
    {operationStep && <p class="term-help" aria-live="polite">
      {t(OPERATION_STEP_KEYS[operationStep.kind], {
        number: operationStep.number,
        total: operationStep.total,
      })}
    </p>}
    {state.status === 'mempool' && <p class="term-help">
      <TermExplanation term="mempool" locale={locale} t={t} />
    </p>}
    {state.status !== 'proving' && transactionId(state.txid, t)}
    {state.status === 'confirmed' && <span>{t('transaction.block', {
      height: state.height.toLocaleString(locale),
    })}</span>}
    {state.status === 'confirmed' && state.mintShortfall
      && <MintReferralShortfall shortfall={state.mintShortfall} locale={locale} t={t} />}
  </div>;
}
