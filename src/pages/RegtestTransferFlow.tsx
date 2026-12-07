import { useState } from 'preact/hooks';
import { buildRegtestTransfer, finalizeRegtestTransfer } from '../wallet/regtest-actions';
import type { TransferStep } from '../wallet/regtest-browser-transfer';
import type { RegtestStatus } from '../wallet/regtest-client';
import { prepareRegtestDraft, signRegtestDraft, type RegtestDraft } from '../wallet/regtest-signing';
import { getUsedViewKeyIndexes, recordUsedViewKeyIndex } from '../wallet/view-key-indexes';
import { PsbtOutputConfirmation } from '../components/PsbtOutputConfirmation';
import type { Translator } from './page-types';

// Regtest only: sends whole ZSAT to the session's second test wallet. When no one or two notes reach the amount, the
// wallet first merges notes; each merge is its own signed step of one guided flow, and the next step is planned again
// from the wallet's notes, so coming back later continues where the flow stopped.
type Props = {
  locale: string;
  t: Translator;
  ownerPk: string;
  onStatus: (status: RegtestStatus) => void;
};

export function RegtestTransferFlow({ locale, t, ownerPk, onStatus }: Props) {
  const [amountZsat, setAmountZsat] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState<RegtestDraft | null>(null);
  const [step, setStep] = useState<{ kind: TransferStep; current: number; total: number } | null>(null);
  const identity = { ownerPk };

  const build = async () => {
    setBusy(true);
    setNotice('');
    try {
      const usedViewKeyIndexes = await getUsedViewKeyIndexes('regtest', identity);
      const built = await buildRegtestTransfer(amountZsat, usedViewKeyIndexes);
      const done = step?.kind === 'MERGE' ? step.current : 0;
      setStep({ kind: built.step, current: done + 1, total: done + 1 + built.stepsAfterThis });
      setDraft(prepareRegtestDraft(built));
    } catch (error) {
      setNotice((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!draft) return;
    setBusy(true);
    setNotice('');
    try {
      const status = await finalizeRegtestTransfer(draft.draftId, await signRegtestDraft(draft));
      await recordUsedViewKeyIndex('regtest', identity, status.transfer.changeViewKeyIndex);
      setDraft(null);
      onStatus(status);
      if (step?.kind === 'MERGE') {
        setNotice(t('regtest.mergeConfirmed', { height: status.transfer.height }));
        return;
      }
      setStep(null);
      setAmountZsat('');
      setNotice(t('regtest.transferConfirmed', { height: status.transfer.height }));
    } catch (error) {
      setNotice((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return <section class="form-card regtest-card" aria-label={t('regtest.transferTitle')}>
    <h2>{t('regtest.transferTitle')}</h2>
    <label>
      <span>{t('regtest.transferAmount')}</span>
      <input
        inputMode="numeric"
        value={amountZsat}
        disabled={busy || draft !== null || step !== null}
        onInput={(event) => setAmountZsat((event.target as HTMLInputElement).value.trim())}
      />
    </label>
    {!draft && <button class="button button-primary button-wide" disabled={busy || amountZsat === ''} onClick={build}>
      {busy ? t('regtest.working') : t('regtest.reviewTransfer')}
    </button>}
    {step && step.total > 1 && <p class="inline-result" role="status">
      {t('regtest.mergeFirst', { merges: step.total - 1 })} · {t('regtest.mergeProgress', step)}
    </p>}
    {draft && <section aria-label="TRANSFER transaction confirmation">
      {draft.prepared.map((prepared) => <PsbtOutputConfirmation
        prepared={prepared} locale={locale} t={t}
      />)}
      <button class="button button-primary button-wide" disabled={busy} onClick={confirm}>
        {busy ? t('regtest.working') : t('regtest.signAndBroadcast')}
      </button>
    </section>}
    {notice && <p class="inline-result" role="status">{notice}</p>}
  </section>;
}
