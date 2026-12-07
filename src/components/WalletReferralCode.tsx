import type { Translator } from '../pages/page-types';
import type { OwnReferralCodeState } from '../referral/use-selected-own-referral-code';
import { useSelectedOwnReferralCode } from '../referral/use-selected-own-referral-code';
import { formatSensitiveIdentifier } from '../format/sensitive-identifier';
import { CopyTextButton } from './CopyTextButton';
import { Skeleton } from './Skeleton';
import type { TransactionSummary } from '../api/types';
import { WalletReferrerPayout } from './WalletReferrerPayout';
import { buildReferralShareUrl } from '../referral/pending-referral-code';
import { routeMode } from '../routing';

export function WalletReferralCodeContent({ state, t }: { state: OwnReferralCodeState; t: Translator }) {
  return <div class="wallet-account-row wallet-referral-code">
    <span>{t('wallet.myReferralCode')}</span>
    {state.loading ? <Skeleton width="12ch" height="1em" label={t('wallet.myReferralCode')} />
      : state.error ? <span>{t('wallet.referralCodeReadFailed')}</span>
        : state.code ? <div class="wallet-referral-code-value">
          <code title={state.code} aria-label={state.code}>{formatSensitiveIdentifier(state.code)}</code>
          <CopyTextButton value={state.code} t={t} />
        </div> : <span>{t('wallet.referralCodeAfterMint')}</span>}
  </div>;
}

// The link opens the market with this code filled in; the market page ignores it when the buyer is already bound.
export function WalletReferralLink({ code, locale, t, origin = location.origin }: {
  code: string;
  locale: string;
  t: Translator;
  origin?: string;
}) {
  const link = buildReferralShareUrl(origin, locale, code, routeMode, 'market');
  return <div class="wallet-account-row wallet-referral-link">
    <span>{t('wallet.myReferralLink')}</span>
    <div class="wallet-referral-code-value">
      <code title={link} aria-label={link}>{formatSensitiveIdentifier(link)}</code>
      <CopyTextButton value={link} t={t} />
    </div>
  </div>;
}

export function WalletReferralCode({ t, locale, dataVersion, bitcoinAddress, feeRateSatPerVb, onTransaction }: {
  t: Translator;
  locale: string;
  dataVersion: number;
  bitcoinAddress: string;
  feeRateSatPerVb?: number | null;
  onTransaction: (summary: TransactionSummary) => void;
}) {
  const state = useSelectedOwnReferralCode(true, dataVersion);
  return <>
    <WalletReferralCodeContent state={state} t={t} />
    {state.code && <WalletReferralLink code={state.code} locale={locale} t={t} />}
    {state.selection && <WalletReferrerPayout key={state.selection.ownerPk} selection={state.selection}
      bitcoinAddress={bitcoinAddress} feeRateSatPerVb={feeRateSatPerVb} t={t}
      onTransaction={onTransaction} />}
  </>;
}
