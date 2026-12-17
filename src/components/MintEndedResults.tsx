import { useEffect, useState } from 'preact/hooks';
import type { ZsatApi } from '../api/types';
import type { Locale } from '../i18n';
import { isPhaseTwoOpen } from '../node/launch-phase';
import { ACTIVE_NETWORK } from '../node/network';
import type { NodeSnapshot } from '../node/snapshot-types';
import type { Translator } from '../pages/page-types';
import { isNodeDataSource } from '../api/node-data-source';
import { getNodeWallet } from '../wallet/node-wallet';
import { getWalletSession, subscribeToCurrentWalletValue } from '../wallet/wallet-connection-state';
import { useNodeBalance } from '../wallet/use-node-balance';
import { BalanceReadFailure } from './BalanceReadFailure';
import { isWalletBalanceVisible, subscribeToCurrentWalletBalanceVisibility } from '../wallet/wallet-balance-visibility';
import { readNodeWalletCursor } from '../api/node-wallet-balance';
import { MintStagePrices } from './MintStagePrices';
import { MintCostDetails } from './MintCostDetails';
import { MintShortfallNotices } from './MintShortfallNotices';
import { NetworkFee } from './NetworkFee';
import { getMintPricing } from '../mint/pricing';
import { VOUCHER_PRICE_SATS, VOUCHERS_PER_MINT } from 'zerosats-validator/consensus/params';
import { estimateNetworkFee, getMintTotalSats } from '../fees/network-fee';
import type { ScanCursor } from '../wallet/scan-cursor';

export function mintShareCountFromCursor(cursor: ScanCursor): number {
  return cursor.entitlements.filter((entry) =>
    Number.isSafeInteger(entry.mintKeyIndex) && Number(entry.mintKeyIndex) >= 0).length;
}

function connectedAddress(): string {
  return getWalletSession()?.bitcoinAddress ?? getNodeWallet()?.account.address ?? '';
}

export function MintEndedResults(props: {
  api: ZsatApi;
  dataVersion: number;
  locale: Locale;
  t: Translator;
  snapshot: NodeSnapshot;
  soldShares: number;
  onNavigate: (page: string) => void;
}) {
  const { api, dataVersion, locale, t, snapshot, soldShares, onNavigate } = props;
  const [address, setAddress] = useState(connectedAddress);
  const [visible, setVisible] = useState(isWalletBalanceVisible);
  const [mintShareCount, setMintShareCount] = useState<number | null>(null);
  const balanceRead = useNodeBalance(api, address, dataVersion);
  const { balance } = balanceRead;
  useEffect(() => subscribeToCurrentWalletValue(connectedAddress, setAddress), []);
  useEffect(() => subscribeToCurrentWalletBalanceVisibility(setVisible), []);
  useEffect(() => {
    setMintShareCount(null);
    if (!isNodeDataSource || !address) return;
    let active = true;
    void readNodeWalletCursor().then((cursor) => {
      if (active) setMintShareCount(mintShareCountFromCursor(cursor));
    }).catch(() => {
      if (active) setMintShareCount(null);
    });
    return () => { active = false; };
  }, [address, dataVersion]);
  const hasPending = (balance?.pendingAtomic ?? balance?.pendingZsat ?? 0n) > 0n
    || (balance?.pendingVoucherCount ?? 0n) > 0n;

  return <>
    <MintShortfallNotices dataVersion={dataVersion} locale={locale} t={t} />
    <MintEndedSummary locale={locale} t={t} snapshot={snapshot} soldShares={soldShares}
      onNavigate={onNavigate} hasShare={mintShareCount !== null && mintShareCount > 0}
      shareAmount={visible ? mintShareCount?.toLocaleString(locale) ?? '' : '••••••'}
      connected={Boolean(hasPending) && isPhaseTwoOpen(ACTIVE_NETWORK, snapshot.launchPhase)} />
    {address && <BalanceReadFailure state={balanceRead} t={t} />}
  </>;
}

export function MintEndedSummary(props: {
  locale: Locale;
  t: Translator;
  snapshot: NodeSnapshot;
  soldShares: number;
  onNavigate: (page: string) => void;
  hasShare: boolean;
  shareAmount: string;
  connected: boolean;
}) {
  const { locale, t, snapshot, soldShares, onNavigate, hasShare, shareAmount, connected } = props;
  const pricing = getMintPricing(soldShares, 1, snapshot.mintReferralMode);
  const voucherFeeSats = VOUCHER_PRICE_SATS * BigInt(VOUCHERS_PER_MINT);
  const networkFeeSats = estimateNetworkFee('MINT', {}, snapshot.feeRateSatPerVb);
  const totalSats = networkFeeSats === null
    ? null : getMintTotalSats(pricing.mintCostSats, voucherFeeSats, networkFeeSats);
  return <section class="mint-ended-results">
    <h2>{t('mint.ended')}</h2>
    <div class="fee-row"><span>{t('mint.soldLabel')}</span><strong>{soldShares.toLocaleString(locale)}</strong></div>
    <div class="fee-row"><span>{t('mint.totalShares')}</span>
      <strong>{snapshot.totalShares.toLocaleString(locale)}</strong></div>
    <div class="fee-row"><span>{t('mint.closeHeight')}</span>
      <strong>{snapshot.mintCloseHeight?.toLocaleString(locale) ?? '—'}</strong></div>
    {hasShare && <div class="fee-row"><span>{t('mint.yourShare')}</span>
      <strong>{shareAmount}</strong></div>}
    {connected && <button class="button button-primary" onClick={() => onNavigate('claim')}>
      {t('home.claim')}
    </button>}
    <details>
      <summary>{t('mint.details')}</summary>
      <label class="field-label" for="ended-mint-units">{t('mint.quantity')}</label>
      <input id="ended-mint-units" type="number" value="1" disabled />
      <div class="fee-row"><span>{t('mint.shareCost.one', { count: 1 })}</span>
        <strong>{pricing.mintCostSats.toLocaleString(locale)} sats</strong></div>
      <div class="fee-row"><span>{t('mint.voucherPurchase', {
        count: VOUCHERS_PER_MINT,
        amount: voucherFeeSats.toLocaleString(locale),
      })}</span></div>
      <div class="fee-row"><span>{t('mint.cost')}</span>
        <NetworkFee snapshot={snapshot} t={t} locale={locale} type="MINT" params={{}} /></div>
      <div class="fee-row"><span>{t('mint.totalCost')}</span>
        <strong>{totalSats === null ? t('mint.walletDetermines') : `${totalSats.toLocaleString(locale)} sats`}</strong>
      </div>
      <MintCostDetails locale={locale} t={t} voucherWalletAddress={pricing.voucherWalletAddress} />
      <MintStagePrices soldShares={soldShares} locale={locale} t={t} />
    </details>
  </section>;
}
