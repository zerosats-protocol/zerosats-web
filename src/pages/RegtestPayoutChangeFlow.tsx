import { useEffect, useState } from 'preact/hooks';
import {
  buildRegtestPayoutChange,
  finalizeRegtestPayoutChange,
  subscribeToRegtest,
} from '../wallet/regtest-actions';
import { regtestReferrerOwnerId } from '../wallet/regtest-wallet-state';
import type { RegtestStatus } from '../wallet/regtest-client';
import { prepareRegtestDraft, signRegtestDraft, type RegtestDraft } from '../wallet/regtest-signing';
import { getWalletErrorMessageKey } from '../wallet/error-message-key';
import { PsbtOutputConfirmation } from '../components/PsbtOutputConfirmation';
import type { Translator } from './page-types';

// Regtest only (R3): the owner of this page's first MINT sets or changes its referral payout address with a
// registration-only CLAIM after the mint closes. Changes are at least 144 blocks apart.
export function RegtestPayoutChangeFlow({ locale, t }: { locale: string; t: Translator }) {
  const [regtest, setRegtest] = useState<RegtestStatus | null>(null);
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState<RegtestDraft | null>(null);
  const [singleNodeCheck, setSingleNodeCheck] = useState(false);
  useEffect(() => subscribeToRegtest(setRegtest), []);
  if (!regtest?.connected || !regtest.mintEnded || !regtestReferrerOwnerId()) return null;

  const showError = (error: unknown) => {
    const code = (error as { code?: string }).code;
    const key = code ? getWalletErrorMessageKey(code) : undefined;
    setNotice(key ? t(key) : (error as Error).message);
  };
  const build = async () => {
    setBusy(true);
    setNotice('');
    try {
      const built = await buildRegtestPayoutChange(address);
      setSingleNodeCheck(built.payoutSeqAgreedNodes === 1);
      setDraft(prepareRegtestDraft(built));
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  };
  const confirm = async () => {
    if (!draft) return;
    setBusy(true);
    setNotice('');
    try {
      const status = await finalizeRegtestPayoutChange(draft.draftId, await signRegtestDraft(draft));
      setDraft(null);
      setAddress('');
      setNotice(t('regtest.payoutChangeConfirmed', { height: status.payoutChange.height }));
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  };

  return <section class="form-card regtest-card" aria-label={t('regtest.payoutChangeTitle')}>
    <h2>{t('regtest.payoutChangeTitle')}</h2>
    <p class="term-help">{t('regtest.payoutChangeHelp')}</p>
    <label>
      <span>{t('regtest.payoutChangeAddress')}</span>
      <input
        value={address}
        disabled={busy || draft !== null}
        onInput={(event) => setAddress((event.target as HTMLInputElement).value.trim())}
      />
    </label>
    {!draft && <button class="button button-primary button-wide" disabled={busy || address === ''} onClick={build}>
      {busy ? t('regtest.working') : t('regtest.reviewPayoutChange')}
    </button>}
    {draft && <section aria-label="CLAIM transaction confirmation">
      {singleNodeCheck && <p class="inline-result" role="status">{t('wallet.referrerPayoutSeqSingleNode')}</p>}
      {draft.prepared.map((prepared) => <PsbtOutputConfirmation prepared={prepared} locale={locale} t={t} />)}
      <button class="button button-primary button-wide" disabled={busy} onClick={confirm}>
        {busy ? t('regtest.working') : t('regtest.signAndBroadcast')}
      </button>
    </section>}
    {notice && <p class="inline-result" role="status">{notice}</p>}
  </section>;
}
