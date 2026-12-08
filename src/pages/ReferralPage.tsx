import { useEffect, useState } from 'preact/hooks';
import { PageFrame } from '../components/PageFrame';
import { CopyTextButton } from '../components/CopyTextButton';
import type { PageProps } from './page-types';
import { RegtestPayoutChangeFlow } from './RegtestPayoutChangeFlow';
import { isNodeDataSource } from '../api/node-data-source';
import { isWalletConnected, subscribeToCurrentWalletConnection } from '../wallet/wallet-connection-state';
import { ACTIVE_NETWORK } from '../node/network';
import { useSelectedOwnReferralCode } from '../referral/use-selected-own-referral-code';
import { WalletReferrerPayout } from '../components/WalletReferrerPayout';
import { ReferralBtcPayout } from '../components/ReferralBtcPayout';
import { getNodeWallet } from '../wallet/node-wallet';
import {
  MIN_LOT_PRICE_SATS, REFERRAL_REWARD_ATOMIC_PER_SHARE, REFERRER_FEE_BPS,
} from 'zerosats-validator/consensus/params';
import { getReferralRewardText } from '../mint/referral-reward-display';
import { shownMintRule } from '../mint/referral-mode';
import { formatBurnPercent } from '../market/price-view';
import { formatAtomicZsat } from '../market/format-atomic-zsat';
import { formatSats } from '../market/format-sats';
import { copyText } from '../format/copy-text';
import { navigateToRoute, routeMode } from '../routing';
import {
  buildReferralShareUrl,
  readReferralCodeFromUrl,
  setPendingReferralCode,
} from '../referral/pending-referral-code';

export function ReferralPage(
  { locale, t, snapshot, onTransaction, dataVersion = 0 }: PageProps & { dataVersion?: number },
) {
  const [copied, setCopied] = useState(false);
  const [walletConnected, setWalletConnected] = useState(isWalletConnected);
  const { code: referralCode, error: referralError, loading: referralLoading, selection } =
    useSelectedOwnReferralCode(walletConnected, dataVersion);
  const referral = snapshot.referral;
  // "btc-10pct": a referral is 10% of the MINT payment in BTC, paid to the registered payout address; a referrer mints
  // first (eligibility), then registers, and shares the link once the registration is confirmed (design section 4).
  const btcReferral = shownMintRule(snapshot.mintReferralMode, ACTIVE_NETWORK).btc;
  const rewardZsat = formatAtomicZsat(REFERRAL_REWARD_ATOMIC_PER_SHARE.toString());
  const minimumPrice = formatSats(MIN_LOT_PRICE_SATS, locale);
  const referralUrl = referralCode
    ? buildReferralShareUrl(location.origin, locale, referralCode, routeMode, 'market')
    : '';

  useEffect(() => subscribeToCurrentWalletConnection(setWalletConnected), []);
  useEffect(() => {
    const route = routeMode === 'hash' ? location.hash.slice(1) : location.pathname;
    if (!/^\/[^/]+\/referral\/[^/]+\/?$/.test(route)) return;
    const code = readReferralCodeFromUrl(new URL(location.href));
    if (code === null) return;
    setPendingReferralCode(code, ACTIVE_NETWORK);
    navigateToRoute(`/${locale}/mint?ref=${encodeURIComponent(code)}`, true);
  }, []);
  const copyReferralLink = async () => {
    setCopied(await copyText(referralUrl));
  };

  if (isNodeDataSource) {
    return <PageFrame locale={locale} t={t} className="referral-page"
      eyebrow={t('nav.referral')} title={t('referral.title')} subtitle="">
      <section class="referral-summary" aria-label={t('referral.title')}>
        <div class="referral-row referral-code-row">
          <span>{t('referral.codeLabel')}</span>
          <span class="referral-code-value">
            <strong class="mono-value">{!walletConnected
              ? t('referral.connectWallet')
              : referralError ? t('referral.codeReadFailed')
                : referralLoading ? t('wallet.referralCodeLoading')
                : referralCode || t('referral.mintForCode')}</strong>
            {referralCode && <CopyTextButton value={referralCode} t={t} />}
            {referralCode && <button class="button button-quiet" onClick={copyReferralLink}>
              {copied ? t('referral.copied') : t('referral.copyLink')}
            </button>}
          </span>
        </div>
      </section>
      {selection && onTransaction && <section class="referral-payout" aria-label={t('wallet.referrerPayoutAddress')}>
        <WalletReferrerPayout key={selection.ownerPk} selection={selection}
          bitcoinAddress={getNodeWallet()?.account.address ?? ''} feeRateSatPerVb={snapshot.feeRateSatPerVb}
          t={t} onTransaction={onTransaction} btc={btcReferral} />
      </section>}
      {btcReferral && selection && <ReferralBtcPayout payoutAddress={selection.payoutAddress} t={t} />}
      {btcReferral && <p class="form-note">{t('referral.btcRegisterFirst')}</p>}
      <p class="referral-eligibility">{t(btcReferral ? 'referral.btcRules' : 'referral.neutralRules', {
        mintReward: getReferralRewardText(),
        buyPercent: formatBurnPercent(Number(REFERRER_FEE_BPS)),
      })}</p>
      {import.meta.env.DEV && <RegtestPayoutChangeFlow locale={locale} t={t} />}
    </PageFrame>;
  }

  return <PageFrame locale={locale} t={t} className="referral-page"
    eyebrow={t('nav.referral')} title={t('referral.title')} subtitle="">
    <section class="referral-summary" aria-label={t('referral.title')}>
      <div class="referral-row referral-code-row">
        <span>{t('referral.codeLabel')}</span>
        <span class="referral-code-value">
          <strong class="mono-value">{referral.eligible ? referral.referralCode : '—'}</strong>
          <button class="button button-quiet" onClick={copyReferralLink} disabled={!referral.eligible}>
            {copied ? t('referral.copied') : t('referral.copyLink')}
          </button>
        </span>
      </div>
      <Metric label={t('referral.boundAddresses')} value={String(referral.boundAddresses)} />
      <Metric label={t('referral.mintedReward')} value={`${formatAtomicZsat(referral.mintedRewardAtomic)} ZSAT`} />
      <Metric label={t('referral.referredVolume')} value={`${formatSats(referral.referredVolumeSats, locale)} sats`} />
      <Metric label={t('referral.totalBtc')} value={`${formatSats(referral.earnedSats, locale)} sats`} />
    </section>
    <p class="referral-eligibility">{referral.eligible ? t('referral.eligibleText')
      : t('referral.ineligibleText', { minimum: minimumPrice })}</p>
    <section class="market-panel">
      <h2>{t('referral.earnings')}</h2>
      {referral.entries.map((entry) => <div class="fee-row" key={entry.id}>
        <span>{t('referral.marketPurchase')} · <code>{entry.id}</code></span>
        <strong>{formatSats(entry.amountSats, locale)} sats</strong>
      </div>)}
    </section>
    <section class="market-panel referral-rules">
      <h2>{t('referral.rules')}</h2>
      <ul>
        <li>{t('referral.rulePermanent')}</li><li>{t('referral.ruleSelf')}</li>
        <li>{t('referral.ruleNoReferrer')}</li>
        <li>{t('referral.ruleEligibility', { minimum: minimumPrice })}</li>
      </ul>
      <p>{t('referral.rewardPerShare', { amount: rewardZsat })}</p>
    </section>
    {import.meta.env.DEV && <RegtestPayoutChangeFlow locale={locale} t={t} />}
  </PageFrame>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div class="referral-row"><span>{label}</span><strong>{value}</strong></div>;
}
