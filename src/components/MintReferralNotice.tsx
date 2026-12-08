import type { MintReferralOutcome } from '../api';
import { formatSats } from '../market/format-sats';
import { payoutAddress } from '../mint/mint-referral-outputs';
import type { Translator } from '../pages/page-types';

const REASONS = new Set(['SELF', 'UNKNOWN', 'INELIGIBLE', 'PAYER_UNRESOLVED', 'NO_PAYOUT_SCRIPT', 'PROTOCOL_SCRIPT',
  'BELOW_DUST']);

// Twenty-fourth review L-3 (CTO): a "btc-10pct" MINT says before it is signed where its referral goes: the 10% and
// the address of the referrer the code names, or of the referrer the payer address is already bound to, or why the
// code is not paid (and that the whole payment goes to the project). Confirming again signs the MINT as shown.
export function MintReferralNotice({ outcome, locale, t }: { outcome: MintReferralOutcome; locale: string;
  t: Translator }) {
  if (outcome.paid) {
    return <p class="inline-result" role="alert">{t(outcome.entered ? 'mint.referralPaid' : 'mint.referralBoundOther', {
      sats: `${formatSats(outcome.referralSats, locale)} sats`, address: payoutAddress(outcome.payoutScriptHex) })}</p>;
  }
  const reason = outcome.ignoredReason !== null && REASONS.has(outcome.ignoredReason) ? outcome.ignoredReason : 'OTHER';
  return <p class="inline-result" role="alert">
    {t(`mint.referralNotPaid.${reason}`)} {t('mint.referralNotPaidAllToProject')}
  </p>;
}
