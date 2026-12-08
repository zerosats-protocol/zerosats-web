import { TermExplanation } from './TermExplanation';
import { CopyableSensitiveIdentifier } from './CopyableSensitiveIdentifier';
import { formatSensitiveIdentifier } from '../format/sensitive-identifier';
import { getReferralRewardText } from '../mint/referral-reward-display';
import { getNoReferrerRewardAddress } from '../validator/no-referrer-reward-address';
import { ACTIVE_NETWORK } from '../node/network';
import type { Locale } from '../i18n';
import type { Translator } from '../pages/page-types';

const referralRewardText = getReferralRewardText();
const noReferrerRewardAddress = getNoReferrerRewardAddress(ACTIVE_NETWORK);

// btc: the nodes run the "btc-10pct" MINT rule, under which a referral is 10% of the payment in BTC and there is no
// no-referrer address.
export function MintCostDetails(props: { locale: Locale; t: Translator; voucherWalletAddress: string;
  btc?: boolean }) {
  const { locale, t, voucherWalletAddress, btc = false } = props;
  return <details class="mint-cost-details">
    <summary>{t('mint.costDetails')}</summary>
    <p class="term-help">
      <TermExplanation term="note" locale={locale} t={t} />{' '}
      <TermExplanation term="anchor" locale={locale} t={t} />{' '}
      <TermExplanation term="satPerVb" locale={locale} t={t} />
    </p>
    <p class="form-note">
      {t('mint.voucherDestination')}
      <code class="mono address-value sensitive-identifier"
        title={voucherWalletAddress || undefined}
        aria-label={voucherWalletAddress || undefined}
      >{voucherWalletAddress
        ? formatSensitiveIdentifier(voucherWalletAddress)
        : t('mint.notConfigured')}</code>
    </p>
    {btc ? <p class="form-note">{t('mint.referralBtc')}</p>
      : <p class="form-note">{t('mint.referralReward', { amount: referralRewardText })}</p>}
    {!btc && noReferrerRewardAddress && <p class="form-note">
      <CopyableSensitiveIdentifier value={noReferrerRewardAddress} t={t} />
    </p>}
  </details>;
}
