import { mintReferralSats } from 'zerosats-validator/consensus/params';
import type { Translator } from '../pages/page-types';

// A "btc-10pct" MINT with a referral code splits its payment P in the same transaction: 10% (r, rounded down) to the
// referrer's registered address and the rest to the project. Below 546 sats r would be dust, so all of P goes to the
// project. Whether the code is paid at all is known only once the nodes' referral facts are read; the confirmation
// says so before signing.
export function MintReferralSplit({ paymentSats, locale, t }: { paymentSats: bigint; locale: string;
  t: Translator }) {
  const { effectiveReferralSats } = mintReferralSats(paymentSats);
  if (effectiveReferralSats === 0n) return <p class="form-note">{t('mint.referralSplitBelowDust')}</p>;
  return <div class="fee-row">
    <span>{t('mint.referralSplit')}</span>
    <strong>{t('mint.referralSplitAmounts', {
      projectSats: (paymentSats - effectiveReferralSats).toLocaleString(locale),
      referrerSats: effectiveReferralSats.toLocaleString(locale),
    })}</strong>
  </div>;
}
