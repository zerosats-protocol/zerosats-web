import { useState } from 'preact/hooks';
import { MAX_VOUCHERS_PER_BUY } from 'zerosats-validator/consensus/params';
import { buildRegtestVoucherBuy, finalizeRegtestVoucherBuy } from '../wallet/regtest-actions';
import type { RegtestStatus } from '../wallet/regtest-client';
import { prepareRegtestDraft, signRegtestDraft, type RegtestDraft } from '../wallet/regtest-signing';
import {
  getUsedViewKeyIndexes,
  getUsedVoucherKeyIndexes,
  recordUsedViewKeyIndex,
  recordUsedVoucherKeyIndex,
} from '../wallet/view-key-indexes';
import { PsbtOutputConfirmation } from '../components/PsbtOutputConfirmation';
import type { Translator } from './page-types';

// Wallet default per purchase (project decision); the allowed range is 1 to MAX_VOUCHERS_PER_BUY.
const DEFAULT_VOUCHER_COUNT = 5;

type Props = {
  locale: string;
  t: Translator;
  ownerPk: string;
  onStatus: (status: RegtestStatus) => void;
};

export function RegtestVoucherBuyFlow({ locale, t, ownerPk, onStatus }: Props) {
  const [countText, setCountText] = useState(String(DEFAULT_VOUCHER_COUNT));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState<RegtestDraft | null>(null);
  const identity = { ownerPk };
  const count = Number(countText);
  const countValid = Number.isSafeInteger(count) && count >= 1 && count <= MAX_VOUCHERS_PER_BUY;

  const build = async () => {
    setBusy(true);
    setNotice('');
    try {
      const [usedVoucherKeyIndexes, usedViewKeyIndexes] = await Promise.all([
        getUsedVoucherKeyIndexes('regtest', identity),
        getUsedViewKeyIndexes('regtest', identity),
      ]);
      setDraft(prepareRegtestDraft(await buildRegtestVoucherBuy(count, usedVoucherKeyIndexes, usedViewKeyIndexes)));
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
      const status = await finalizeRegtestVoucherBuy(draft.draftId, await signRegtestDraft(draft));
      await recordUsedVoucherKeyIndex('regtest', identity, status.voucherBuy.voucherKeyIndex);
      await recordUsedViewKeyIndex('regtest', identity, status.voucherBuy.viewKeyIndex);
      setDraft(null);
      setNotice(t('regtest.voucherBuyConfirmed', { count: status.voucherBuy.count, height: status.voucherBuy.height }));
      onStatus(status);
    } catch (error) {
      setNotice((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return <section class="form-card regtest-card" aria-label={t('regtest.voucherBuyTitle')}>
    <h2>{t('regtest.voucherBuyTitle')}</h2>
    <label>
      <span>{t('regtest.voucherCount', { max: MAX_VOUCHERS_PER_BUY })}</span>
      <input
        inputMode="numeric"
        value={countText}
        disabled={busy || draft !== null}
        onInput={(event) => setCountText((event.target as HTMLInputElement).value.trim())}
      />
    </label>
    {!draft && <button class="button button-primary button-wide" disabled={busy || !countValid} onClick={build}>
      {busy ? t('regtest.working') : t('regtest.reviewVoucherBuy')}
    </button>}
    {draft && <section aria-label="VOUCHER_BUY transaction confirmation">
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
