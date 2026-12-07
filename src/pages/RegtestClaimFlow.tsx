import { MAX_CLAIM_OWNERS } from 'zerosats-validator/consensus/params';
import { useState } from 'preact/hooks';
import { RegtestWalletAdapter } from '../wallet/adapters';
import { buildRegtestClaim, finalizeRegtestClaim } from '../wallet/regtest-actions';
import { remainingClaimSteps } from '../wallet/regtest-wallet-state';
import type { RegtestStatus } from '../wallet/regtest-client';
import { prepareSigning, signPreparedPsbt, type PreparedSigning } from '../wallet/psbt-confirmation';
import { PsbtOutputConfirmation } from '../components/PsbtOutputConfirmation';
import type { Translator } from './page-types';

// One CLAIM carries at most four MINT owners, so more owners are claimed in a guided flow of several CLAIMs (step k of
// N). Each step is planned from the owners still unclaimed, so leaving and coming back continues where it stopped.
// onConfirmed receives the success message of the last step: it clears the pending amount, which unmounts this flow.
type Props = {
  locale: string;
  t: Translator;
  onStatus: (status: RegtestStatus) => void;
  onConfirmed: (message: string) => void;
};

export function RegtestClaimFlow({ locale, t, onStatus, onConfirmed }: Props) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [progress, setProgress] = useState<{ step: number; total: number } | null>(null);
  const [draft, setDraft] = useState<{
    draftId: string;
    prepared: PreparedSigning[];
    toSignInputs: { index: number; address: string }[][];
    carrierInputIndexes: number[][];
  } | null>(null);

  const build = async () => {
    setBusy(true);
    setNotice('');
    try {
      const remaining = remainingClaimSteps();
      const done = progress && progress.step <= progress.total ? progress.step - 1 : 0;
      setProgress({ step: done + 1, total: done + remaining });
      const result = await buildRegtestClaim();
      setDraft({ draftId: result.draftId,
        prepared: result.psbts.map((psbtBase64) => prepareSigning(psbtBase64, { network: 'regtest' })),
        toSignInputs: result.toSignInputs, carrierInputIndexes: result.carrierInputIndexes });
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
      const adapter = new RegtestWalletAdapter();
      const signedPsbts = await Promise.all(draft.prepared.map((prepared, index) =>
        signPreparedPsbt(adapter, prepared, {
          toSignInputs: draft.toSignInputs[index] ?? [],
          regtestCarrierInputIndexes: draft.carrierInputIndexes[index] ?? [],
        }),
      ));
      const status = await finalizeRegtestClaim(draft.draftId, signedPsbts);
      setDraft(null);
      onStatus(status);
      if (remainingClaimSteps() > 0 && progress) {
        setProgress({ step: progress.step + 1, total: progress.total });
        setNotice(t('regtest.claimStepConfirmed', { height: status.claim.height }));
        return;
      }
      onConfirmed(t('regtest.claimConfirmed', { height: status.claim.height }));
    } catch (error) {
      setNotice((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return <>
    {progress && progress.total > 1 && <p class="inline-result" role="status">
      {t('regtest.claimSteps', { total: progress.total, max: MAX_CLAIM_OWNERS })}
      {' · '}{t('regtest.mergeProgress', progress)}
    </p>}
    {!draft && <button class="button button-primary button-wide" disabled={busy} onClick={build}>
      {busy ? t('regtest.working') : t('regtest.reviewClaim')}
      <span aria-hidden="true">↗</span>
    </button>}
    {draft && <section aria-label="CLAIM transaction confirmation">
      <h2>{t('claim.ready')}</h2>
      {draft.prepared.map((prepared) => <PsbtOutputConfirmation
        prepared={prepared} locale={locale} t={t}
      />)}
      <button class="button button-primary button-wide" disabled={busy} onClick={confirm}>
        {busy ? t('regtest.working') : t('regtest.signAndBroadcast')}
      </button>
    </section>}
    {notice && <p class="inline-result" role="status">{notice}</p>}
  </>;
}
