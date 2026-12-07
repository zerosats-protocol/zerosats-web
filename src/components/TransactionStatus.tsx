import type { TransactionState } from '../api';
import type { TransactionOperationStep } from '../api/types';
import type { Locale } from '../i18n';
import type { Translator } from '../pages/page-types';
import { explorerTxUrl } from '../format/explorer-tx-url';
import { ACTIVE_NETWORK } from '../node/network';
import { CopyableSensitiveIdentifier } from './CopyableSensitiveIdentifier';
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

export function transactionFailedProgress(
  failedStep: Exclude<TransactionState['status'], 'failed' | 'confirmed'>,
  includesProof = true,
) {
  const visibleFailedStep = !includesProof && failedStep === 'proving' ? 'signed' : failedStep;
  return transactionProgress(visibleFailedStep, includesProof).map(({ step, current, complete }) => ({
    step,
    failed: current,
    complete,
  }));
}

// Codes that stop a flow before anything was proved or signed: the step it stopped at did not fail, it waits. Its
// label says so instead of "<step> failed" (retest 2026-11-22: "Generate proof failed" was shown for notes held by an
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

export function failedStepLabel(
  step: typeof TRANSACTION_PROGRESS_STEPS[number],
  reasonCode: string,
  t: Translator,
): { label: string; waiting: boolean } {
  const waitingKey = WAITING_STEP_KEYS[reasonCode];
  if (waitingKey !== undefined) return { label: t(waitingKey), waiting: true };
  const stepName = t(step === 'proving' ? 'transaction.proofStep' : `transaction.${step}`);
  return { label: t('transaction.stepFailed', { step: stepName }), waiting: false };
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
    return <div class="transaction-status failed" role="status" aria-live="polite">
      <ol>{transactionFailedProgress(failedStep, includesProof).map(({ step, failed, complete }) => {
        const stopped = failed ? failedStepLabel(step, state.reason.code, t) : null;
        return <li
          class={stopped ? (stopped.waiting ? 'waiting' : 'failed') : complete ? 'complete' : ''}
          aria-label={stopped?.label}
          key={step}
        >
          {complete && <span aria-hidden="true">✓ </span>}
          {stopped ? stopped.label : t(transactionStepMessageKey(step, false))}
        </li>;
      })}</ol>
      <strong>{t('transaction.failed')}</strong>
      <span>{t(state.reason.messageKey, state.reason.values)}</span>
      <code class="transaction-reason-code">{state.reason.code}</code>
      {state.reason.detail && <small>{state.reason.detail}</small>}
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
    {state.status !== 'proving' && <span class="transaction-txid" data-txid={state.txid}>
      <CopyableSensitiveIdentifier value={state.txid} t={t} href={explorerTxUrl(state.txid, ACTIVE_NETWORK)}
        copyFailedKey="transaction.txidCopyFailed" />
    </span>}
    {state.status === 'confirmed' && <span>{t('transaction.block', {
      height: state.height.toLocaleString(locale),
    })}</span>}
  </div>;
}
