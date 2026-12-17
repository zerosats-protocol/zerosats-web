import type { MintReferralOutcome, TransactionSummary } from '../api/types';
import { formatSats } from '../market/format-sats';
import { payoutAddress } from '../mint/mint-referral-outputs';
import { BTC_10PCT, mintEconomics } from '../mint/referral-mode';
import type { Translator } from '../pages/page-types';

const REASONS = new Set(['SELF', 'UNKNOWN', 'INELIGIBLE', 'PAYER_UNRESOLVED', 'NO_PAYOUT_SCRIPT', 'PROTOCOL_SCRIPT',
  'BELOW_DUST']);

// Twenty-fourth review L-3 (CTO): a "btc-10pct" MINT says before it is signed where its referral goes: the 10% and
// the address of the referrer the code names, or of the referrer the payer address is already bound to, or why the
// code is not paid (and that the whole payment goes to the project). Confirming again signs the MINT as shown.
function outcomeText(outcome: MintReferralOutcome, codeEntered: boolean, locale: string, t: Translator): string {
  if (outcome.paid) {
    const key = outcome.entered ? 'mint.referralPaid' : codeEntered ? 'mint.referralBoundOther' : 'mint.referralBound';
    return t(key, { sats: `${formatSats(outcome.referralSats, locale)} sats`,
      address: payoutAddress(outcome.payoutScriptHex) });
  }
  const reason = outcome.ignoredReason !== null && REASONS.has(outcome.ignoredReason) ? outcome.ignoredReason : 'OTHER';
  return `${t(`mint.referralNotPaid.${reason}`)} ${t('mint.referralNotPaidAllToProject')}`;
}

// The referral part of a MINT confirmation. A MINT that pays a referrer also states the risk the buyer takes: the
// referral is judged where the MINT confirms, not where it was signed, and the bitcoin paid is not returned (validator
// 550bff7b1). Minting without a referral has no such risk and is offered there, and when the referral facts stopped
// the MINT; it is never chosen for the user.
export function MintReferralNotice({ summary, locale, t, onWithoutReferral }: { summary: Pick<TransactionSummary,
  'mintReferral' | 'mintReferralStop' | 'mintReferralCode' | 'mintShares' | 'mintWithoutReferral'>;
  locale: string; t: Translator; onWithoutReferral?: () => void }) {
  if (summary.mintWithoutReferral) return <p class="inline-result" role="status">{t('mint.withoutReferral')}</p>;
  const { mintReferral: outcome, mintReferralStop: stop } = summary;
  if (!outcome && !stop) return null;
  const full = BigInt(summary.mintShares ?? 0) * mintEconomics(BTC_10PCT).zsatPerShare;
  return <>
    {stop && <p class="inline-result" role="alert">{t(stop)} {t('mint.referralStopChoice')}</p>}
    {outcome && <p class="inline-result" role="alert">
      {outcomeText(outcome, Boolean(summary.mintReferralCode), locale, t)}</p>}
    {outcome?.paid && <p class="transaction-consequence">{t('mint.referralRisk', {
      full: full.toLocaleString(locale), reduced: (full * 9n / 10n).toLocaleString(locale) })}</p>}
    {(stop || outcome?.paid) && <button class="button button-quiet" type="button" onClick={onWithoutReferral}>
      {t('mint.continueWithoutReferral')}</button>}
  </>;
}
