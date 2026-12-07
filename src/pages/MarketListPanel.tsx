import type { NodeSnapshot } from '../node/snapshot-types';
import { NetworkFee } from '../components/NetworkFee';
import { PrivacyPaymentSelector } from '../components/PrivacyPaymentSelector';
import type { PrivacyPaymentMode } from '../components/PrivacyPaymentSelector';
import type { Translator } from './page-types';
import { formatAtomicZsat } from '../market/format-atomic-zsat';
import { formatSats } from '../market/format-sats';
import { isPrivacyPaymentModeAvailable, needsPrivacyPaymentChoice } from '../wallet/privacy-payment-mode';
import { ACTIVE_NETWORK } from '../node/network';
import { ANCHOR_REFUND_SATS_PER_SHARE } from 'zerosats-validator/consensus/params';
import { isNodeDataSource } from '../api/node-data-source';
import { formatBurnPercent, getMarketBurnBpsAtPrice } from '../market/price-view';
import { balanceBelowSmallestLot, type ListingMinimum, type StandardLotSplit } from '../market/list-lot-limits';
import { formatLotSizeGroups } from '../market/lot-size-groups';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';

type MarketListPanelProps = {
  className: string;
  t: Translator;
  priceSatsPerZsat: number;
  amount: string;
  listingMinimum: ListingMinimum;
  // Null while the minimum lot price is unknown (no usable rule version); listing is off then.
  minimumLotZsat: bigint | null;
  listingSplit: StandardLotSplit;
  anchorSats: bigint;
  marketOpen: boolean;
  validAmount: boolean;
  marketSubmitAvailable: boolean;
  // Why LIST and BUY cannot be sent yet (marketActionReadiness), or null.
  actionNoteKey: string | null;
  balanceLoaded: boolean;
  // The wallet's spendable ZSAT, or null before the balance has loaded.
  availableZsat: bigint | null;
  balanceShortfall: bigint;
  burnAmountAtomic: bigint | null;
  currentPrice: number | null;
  lotGrossPricesSats: bigint[];
  privacy: PrivacyPaymentMode;
  privacyPreference: 'auto' | PrivacyPaymentMode;
  voucherCount: bigint;
  fullPrivacyVoucherCount: bigint | null;
  onAmountChange: (amount: string) => void;
  onPrivacyChange: (privacy: PrivacyPaymentMode) => void;
  // Too few vouchers for full privacy: the holder may buy more instead of paying with their own BTC (docs 7.4).
  onBuyVouchers: () => void;
  onSubmit: () => void;
  maxListLots: number;
  snapshot: NodeSnapshot;
  locale: string;
  simulationEnabled: boolean;
};

export function MarketListPanel(props: MarketListPanelProps) {
  const { t, priceSatsPerZsat, amount, minimumLotZsat, listingSplit, anchorSats } = props;
  const parts = listingSplit.lotsZsat.length;
  const minimumAmountMissing = parts === 0 && minimumLotZsat !== null;
  const { listingMinimum } = props;
  const balanceTooSmall = balanceBelowSmallestLot(props.availableZsat, minimumLotZsat);
  const voucherCountRequired = props.fullPrivacyVoucherCount;
  const fullPrivacySelected = props.privacy === 'full';
  const fullPrivacyRequested = props.privacyPreference === 'full';
  const fullPrivacyFallback = fullPrivacyRequested && !fullPrivacySelected;
  // Full-privacy LIST stays hidden behind FULL_PRIVACY_RELAY_GATE, so this is false until M5 step 3.
  const fullPrivacyEnabled = !isNodeDataSource
    || isPrivacyPaymentModeAvailable('LIST', ACTIVE_NETWORK, 'full');
  const privacyChoiceRequired = fullPrivacyEnabled
    && needsPrivacyPaymentChoice(props.privacyPreference, props.simulationEnabled,
      props.voucherCount, voucherCountRequired, 'LIST', ACTIVE_NETWORK);

  return <section class={`market-panel ${props.className}`} role="tabpanel">
    <div class="market-panel-heading">
      <div>
        <span class="eyebrow-muted">{t('market.listEyebrow')}</span>
        <h2 tabIndex={-1}>{t('market.listTitle')}</h2>
      </div>
      <span class="market-cap">{t('market.maxLots', { count: props.maxListLots })}</span>
    </div>
    <div class="market-quote">
      <span>{t('market.priceTick')}</span>
      <strong class="mono" id="market-tick">
        {priceSatsPerZsat.toLocaleString()} sats/ZSAT
      </strong>
    </div>
    <label class="field-label market-amount-label" for="market-amount">
      {t('market.zsatAmount')}
    </label>
    <div class="amount-field">
      <input id="market-amount" type="number" min="1" value={amount}
        aria-describedby={minimumAmountMissing ? 'market-amount-minimum' : undefined}
        aria-invalid={minimumAmountMissing}
        onInput={(event) => props.onAmountChange((event.currentTarget as HTMLInputElement).value)} />
      <span>ZSAT</span>
    </div>
    {minimumAmountMissing && minimumLotZsat !== null && <p id="market-amount-minimum"
      class="market-disabled-note market-lot-limit-error" role="alert">
      {t('market.minimumListingAmount', { amount: minimumLotZsat.toLocaleString(props.locale) })}
    </p>}
    {'reasonCode' in listingMinimum && <p id="market-rule-version-unavailable"
      class="market-disabled-note market-lot-limit-error" role="alert">
      {listingMinimum.reasonCode === 'RULE_VERSION_UNSUPPORTED'
        ? t('market.standardLots.ruleVersionUnsupported', { version: listingMinimum.ruleVersion })
        : t('market.standardLots.ruleVersionUnavailable')}
    </p>}
    {minimumLotZsat !== null && 'minimumLotSats' in listingMinimum && <p id="market-lot-sizes" class="market-note">
      {t('market.standardLots.sizes', {
        amount: minimumLotZsat.toLocaleString(props.locale),
        minimumSats: listingMinimum.minimumLotSats.toLocaleString(props.locale),
      })}</p>}
    {balanceTooSmall && props.availableZsat !== null && minimumLotZsat !== null && 'minimumLotSats' in listingMinimum
      && <p id="market-balance-below-lot" class="market-disabled-note" role="status">
      {t('market.standardLots.balanceBelowLot', {
        balance: props.availableZsat.toLocaleString(props.locale),
        amount: minimumLotZsat.toLocaleString(props.locale),
        minimumSats: listingMinimum.minimumLotSats.toLocaleString(props.locale),
      })}
    </p>}
    {parts > 0 && <p id="market-lot-split" class="market-lot-split" role="status">
      <span>{t('market.standardLots.split', { count: parts })}</span>
      <strong class="mono">{formatLotSizeGroups(listingSplit.lotsZsat.map((lot) => lot * ATOMIC_PER_ZSAT),
        props.locale, t)} ZSAT</strong>
    </p>}
    {parts > 0 && listingSplit.remainderZsat > 0n && <p id="market-lot-remainder" class="market-note"
      role="status">
      {t('market.standardLots.remainder', {
        amount: listingSplit.remainderZsat.toLocaleString(props.locale),
        listed: listingSplit.listedZsat.toLocaleString(props.locale),
      })}
    </p>}
    <div class="market-breakdown">
      <div><span>{t('market.lotCount')}</span>
        <strong class="mono">{parts.toLocaleString(props.locale)}</strong></div>
      <div><span>{t('market.anchorTotal')}</span>
        <strong class="mono">{anchorSats.toLocaleString()} sats</strong></div>
      {props.validAmount && props.lotGrossPricesSats.map((priceSats, index) => <div key={index}>
        <span>{t('market.lotGross', { index: index + 1 })}</span>
        <strong class="mono">{priceSats.toLocaleString(props.locale)} sats</strong>
      </div>)}
    </div>
    {props.currentPrice === null && <p class="market-note">{t('market.burnUnavailable')}</p>}
    {props.currentPrice !== null && props.burnAmountAtomic !== null && <p class="market-note">
      {t(props.burnAmountAtomic === 0n ? 'market.listingBurnNone' : 'market.listingBurnPreview', {
        amount: formatAtomicZsat(props.burnAmountAtomic.toString()),
        amountListed: listingSplit.listedZsat.toLocaleString(props.locale),
        price: priceSatsPerZsat.toLocaleString(props.locale),
        percent: formatBurnPercent(getMarketBurnBpsAtPrice(props.currentPrice, priceSatsPerZsat)),
      })}</p>}
    <div class="market-fees">
      <span>{t('fees.networkFee')}</span>
      <NetworkFee snapshot={props.snapshot} t={t} locale={props.locale} type="LIST"
        params={{ lotCount: Math.max(1, parts) }} feePayer={fullPrivacySelected ? 'node' : 'wallet'} />
    </div>
    <PrivacyPaymentSelector
      mode={props.privacy}
      voucherCount={props.voucherCount}
      fullPrivacyVoucherCount={voucherCountRequired}
      fullPrivacyEnabled={fullPrivacyEnabled}
      simulationEnabled={props.simulationEnabled}
      choiceRequired={privacyChoiceRequired}
      t={t}
      onChange={props.onPrivacyChange}
      onBuyVouchers={props.onBuyVouchers}
    />
    {fullPrivacyEnabled && fullPrivacyFallback && <p class="market-disabled-note" role="status">
      {!props.simulationEnabled
        ? t('wallet.fullPrivacyComingSoon')
        : t('market.fullPrivacyNeedsVoucher')}
    </p>}
    {props.balanceShortfall > 0n && <p
      class="market-disabled-note listing-balance-shortfall"
      role="alert"
    >
      {t('market.listingBalanceShortfall', {
        amount: formatSats(props.balanceShortfall, props.locale),
      })}
    </p>}
    <button type="button" class="button button-primary button-wide"
      disabled={!props.marketOpen || !props.validAmount || !props.marketSubmitAvailable
        || !props.balanceLoaded || props.balanceShortfall > 0n || fullPrivacyFallback || privacyChoiceRequired}
      onClick={props.onSubmit}>
      {t('market.listAction')}
    </button>
    <p class="market-note">{t('market.listingAnchorSpendNote', {
      amount: ANCHOR_REFUND_SATS_PER_SHARE.toLocaleString(props.locale),
    })}</p>
    {!props.marketOpen && <p class="market-disabled-note">{t('market.listMarketClosed')}</p>}
    {props.actionNoteKey !== null && <p class="market-disabled-note">{t(props.actionNoteKey)}</p>}
  </section>;
}
