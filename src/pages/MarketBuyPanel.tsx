import { useEffect, useState } from 'preact/hooks';
import { formatAtomicZsat } from '../market/format-atomic-zsat';
import type { ApiMarketLot } from '../api/types';
import type { Translator } from './page-types';
import type { NodeSnapshot } from '../node/snapshot-types';
import { ReferralCodeField } from '../components/ReferralCodeField';
import { canUseMarketReferralCode, type MarketReferralCheck } from '../market/referral-code';
import {
  getReferrerPayoutDisclosure,
} from '../market/referrer-payout-display';
import { MAX_BUY_LOTS, MIN_BUY_TOTAL_SATS, REFERRER_FEE_BPS } from 'zerosats-validator/consensus/params';
import { shouldKeepReferralFieldOpen } from '../referral/ReferralNotices';
import { isLotTrading } from '../market/market-lots';
import { marketApiReadErrorText } from '../market/use-market-page-data';
import {
  isBuyPresignReady, marketLotKey, type BuyPresignStatus, type BuyPresignStatuses,
} from '../market/buy-presign-availability';
import { getValidatorMarketBuyQuote } from '../market/market-policy';
import { MarketBuyPayoutBreakdown, buyerPaysBeforeNetworkFeeSats } from './MarketBuyPayoutBreakdown';
import { MarketBuyAmountChoice, MarketBuyLotGroups, MarketBuySelectionTotal } from './MarketBuyAmountChoice';
import type { AmountChoice, AmountOption } from '../market/use-market-buy-selection';
import { scriptHexToBitcoinAddress } from 'zerosats-validator/consensus/browser';
import { ACTIVE_NETWORK } from '../node/network';

export type MarketLot = Omit<ApiMarketLot, 'height' | 'txIndex' | 'status'> & {
  height: number | null;
  txIndex: number | null;
  status: ApiMarketLot['status'];
};

export function getBuyPanelState(
  lots: readonly MarketLot[],
  selectedKeys: readonly string[],
  localBuyTxid?: string | null,
  presignStatuses?: BuyPresignStatuses,
) {
  const selectedLots = lots.filter((lot) => !isLotTrading(lot, localBuyTxid)
    && (!presignStatuses || isBuyPresignReady(lot, presignStatuses))
    && selectedKeys.includes(`${lot.listingId}:${lot.lotIndex}`));
  const allTrading = lots.length > 0 && lots.every((lot) => isLotTrading(lot, localBuyTxid));
  const allPresignsUnavailable = lots.length > 0 && lots.every((lot) => isLotTrading(lot, localBuyTxid)
    || Boolean(presignStatuses && !isBuyPresignReady(lot, presignStatuses)));
  const selectedBuyTotalSats = selectedLots.reduce((total, lot) => total + BigInt(lot.priceSats), 0n);
  return {
    selectedLots,
    allTrading,
    allPresignsUnavailable,
    selectedBuyTotalSats,
    buyDisabled: selectedLots.length === 0 || selectedBuyTotalSats < MIN_BUY_TOTAL_SATS || allTrading,
  };
}

export function isMarketLotCheckboxDisabled(
  lot: MarketLot,
  marketOpen: boolean,
  selectedKeys: readonly string[],
  localBuyTxid?: string | null,
  presignStatuses?: BuyPresignStatuses,
): boolean {
  const key = `${lot.listingId}:${lot.lotIndex}`;
  return isLotTrading(lot, localBuyTxid) || Boolean(presignStatuses && !isBuyPresignReady(lot, presignStatuses))
    || !marketOpen
    || !selectedKeys.includes(key) && selectedKeys.length >= MAX_BUY_LOTS;
}

type MarketBuyPanelProps = {
  className: string;
  p2aMarkerSats?: bigint | null;
  t: Translator;
  selectedPrice: number;
  closestAvailablePrice: number | null;
  onSelectPrice: (price: number) => void;
  marketOpen: boolean;
  marketSubmitAvailable: boolean;
  // Why LIST and BUY cannot be sent yet (marketActionReadiness), or null.
  actionNoteKey: string | null;
  lots: MarketLot[];
  presignStatuses: BuyPresignStatuses;
  localBuyTxid?: string | null;
  lotsReadFailed: boolean;
  lotsReadErrorCode: string | null;
  selectedLots: string[];
  desiredBuyAmount: string;
  autoSelectNotice: string;
  amountChoice: AmountChoice | null;
  onChooseAmountOption: (option: AmountOption) => void;
  referralCode: string;
  referralCheck: MarketReferralCheck;
  protocolPayoutAvailable: boolean;
  noReferrerPayoutAddress: string;
  onReferralCodeChange: (value: string) => void;
  onBuy: () => void;
  onDesiredBuyAmountChange: (value: string) => void;
  // The amount field lost focus: select for what was typed now, without waiting for the typing pause.
  onDesiredBuyAmountCommit?: () => void;
  // A typed amount still waits for its lot search: the selection is an earlier amount's, so Buy waits too.
  amountPending?: boolean;
  onAutoSelect: () => void;
  onToggleLot: (key: string) => void;
  snapshot: NodeSnapshot;
  locale: string;
};

export function MarketBuyPanel(props: MarketBuyPanelProps) {
  const [referralFieldOpen, setReferralFieldOpen] = useState(Boolean(props.referralCode));
  useEffect(() => {
    setReferralFieldOpen((open) => shouldKeepReferralFieldOpen(open, props.referralCode));
  }, [props.referralCode]);
  const { selectedLots, allTrading, allPresignsUnavailable, selectedBuyTotalSats, buyDisabled } = getBuyPanelState(
    props.lots, props.selectedLots, props.localBuyTxid, props.presignStatuses,
  );
  const meetsMinimumBuyTotal = selectedBuyTotalSats >= MIN_BUY_TOTAL_SATS;
  const selectedSellerCount = new Set(selectedLots.map((lot) => lot.listingId)).size;
  const referralCodeStatus = props.referralCheck.status;
  const referralCodeCanBeUsed = canUseMarketReferralCode(referralCodeStatus);
  const canUseProtocolPayout = props.protocolPayoutAvailable || Boolean(props.referralCheck.payoutScriptHex);
  const payoutDisclosure = getReferrerPayoutDisclosure(props.referralCheck);
  const quote = selectedLots.length > 0 ? getValidatorMarketBuyQuote({
    lotGrossSats: selectedLots.map((lot) => BigInt(lot.priceSats)),
    hasReferrer: Boolean(props.referralCheck.payoutScriptHex && referralCodeCanBeUsed),
  }) : null;

  // Before the market opens nothing here can be used: one sentence instead of an inactive form and its notes.
  if (!props.marketOpen) {
    return <section class={`market-panel ${props.className}`} role="tabpanel">
      <p class="market-empty" role="status">{props.t('market.buyMarketClosed')}</p>
    </section>;
  }

  return <section class={`market-panel ${props.className}`} role="tabpanel">
    <div class="market-panel-heading">
      <div><span class="eyebrow-muted">{props.t('market.buyEyebrow')}</span>
        <h2 tabIndex={-1}>{props.t('market.buyTitle')} · {props.selectedPrice.toLocaleString()} sats/ZSAT</h2></div>
      <span class="market-cap">{props.t('market.buyCap', { count: MAX_BUY_LOTS })}</span>
    </div>
    {props.lots.length > 0
      ? <>
        <div class="market-auto-select">
          <label class="field-label" for="market-buy-amount">
            {props.t('market.ladder.buyAmount')}
          </label>
          <div class="amount-field market-buy-amount-field">
            <input id="market-buy-amount" type="number" min="1" value={props.desiredBuyAmount}
              onInput={(event) => props.onDesiredBuyAmountChange(
                (event.currentTarget as HTMLInputElement).value,
              )} onBlur={props.onDesiredBuyAmountCommit} />
            <span>ZSAT</span>
          </div>
          <button type="button" onClick={props.onAutoSelect}>
            {props.t('market.ladder.autoSelect')}
          </button>
          {props.autoSelectNotice && <small role="status">{props.autoSelectNotice}</small>}
          <MarketBuyAmountChoice choice={props.amountChoice} locale={props.locale} t={props.t}
            onChoose={props.onChooseAmountOption} />
        </div>
        <MarketBuyLotGroups locale={props.locale} t={props.t}
          lotsNeeded={props.amountChoice?.selection.lotsNeeded ?? null}
          lotValuesAtomic={props.lots.filter((lot) => !isLotTrading(lot, props.localBuyTxid)
            && isBuyPresignReady(lot, props.presignStatuses)).map((lot) => lot.valueAtomic)} />
        <ul class="market-lot-list">
          {props.lots.map((lot) => {
            const key = `${lot.listingId}:${lot.lotIndex}`;
            return <MarketLotRow key={key} lot={lot}
              checked={selectedLots.some((selected) => selected.listingId === lot.listingId
                && selected.lotIndex === lot.lotIndex)}
              trading={isLotTrading(lot, props.localBuyTxid)}
              presignStatus={props.presignStatuses[marketLotKey(lot)]}
              disabled={isMarketLotCheckboxDisabled(lot, props.marketOpen, props.selectedLots,
                props.localBuyTxid, props.presignStatuses)}
              t={props.t} onToggle={props.onToggleLot} />;
          })}
        </ul>
      </>
      : props.lotsReadFailed
        ? <div class="market-empty" role="alert">
          <p>{marketApiReadErrorText(props.t, props.lotsReadErrorCode ?? 'MARKET_API_READ_FAILED')}</p>
        </div>
        : <div class="market-empty">
        <span aria-hidden="true">⌁</span>
        <p>{props.t('market.emptyLots')}</p>
        {props.closestAvailablePrice !== null && props.closestAvailablePrice !== props.selectedPrice
          && <><small>{props.t('market.closestAvailable', {
            price: props.closestAvailablePrice.toLocaleString(props.locale),
          })}</small>
          <button type="button" class="button button-quiet"
            onClick={() => props.onSelectPrice(props.closestAvailablePrice!)}>
            {props.t('market.switchToClosest')}
          </button></>}
      </div>}
    {quote !== null && <MarketBuyPayoutBreakdown quote={quote} lotCount={selectedLots.length}
      lotGrossSats={selectedBuyTotalSats}
      p2aMarkerSats={props.p2aMarkerSats}
      sellerCount={selectedSellerCount} snapshot={props.snapshot} locale={props.locale} t={props.t}
      noReferrerPayoutAddress={props.noReferrerPayoutAddress}
      referrerPayoutScriptHex={props.referralCheck.payoutScriptHex} />}
    <p class="market-note">{props.t('market.buyerSemiPrivacy')}</p>
    <BoundReferrerNote check={props.referralCheck} t={props.t} />
    {!props.referralCheck.bound && <>
      <ReferralCodeField t={props.t} value={props.referralCode} open={referralFieldOpen}
        onOpenChange={setReferralFieldOpen} onInput={props.onReferralCodeChange} />
      {referralCodeStatus !== 'empty' && props.referralCode.trim() && <p class="market-note" role="status">
        {props.t(`market.referralStatus.${referralCodeStatus}`)}
      </p>}
      {props.referralCode.trim() && payoutDisclosure && <p class="market-note">
        {props.t(payoutDisclosure.messageKey, { percent: payoutDisclosure.percent })}
      </p>}
    </>}
    {quote !== null && <MarketBuySelectionTotal locale={props.locale} t={props.t} lotCount={selectedLots.length}
      amountAtomic={selectedLots.reduce((sum, lot) => sum + BigInt(lot.valueAtomic), 0n)}
      buyerPaysSats={buyerPaysBeforeNetworkFeeSats(quote, selectedBuyTotalSats, props.p2aMarkerSats)} />}
    <button type="button" class="button button-primary button-wide"
      disabled={!props.marketOpen || buyDisabled || props.amountPending === true
        || !props.marketSubmitAvailable || !canUseProtocolPayout || !referralCodeCanBeUsed}
      onClick={() => {
        if (!referralCodeCanBeUsed) return;
        props.onBuy();
      }}>
      {props.t('market.buyAction')}
    </button>
    {allTrading && <p class="market-disabled-note" role="status">{props.t('market.tradingExplanation')}</p>}
    {allPresignsUnavailable && !allTrading && <p class="market-disabled-note" role="status">
      {props.lots.some((lot) => props.presignStatuses[marketLotKey(lot)] === 'error')
        ? props.t('market.presignCheckFailed') : props.t('market.waitingForSellerSignatures')}
    </p>}
    {selectedLots.length > 0 && referralCodeCanBeUsed && !canUseProtocolPayout
      && <p class="market-disabled-note" role="status">
      {props.t('market.protocolPayoutUnavailable')}
    </p>}
    {selectedLots.length > 0 && !meetsMinimumBuyTotal && <p class="market-disabled-note">
      {props.t('market.buyBelowMinimum', {
        amountSats: MIN_BUY_TOTAL_SATS.toLocaleString(props.locale),
      })}
    </p>}
    {props.actionNoteKey !== null && <p class="market-disabled-note">{props.t(props.actionNoteKey)}</p>}
  </section>;
}
// A payer address bound on chain buys with its bound referrer: the code cannot be edited and a link's code is ignored.
function BoundReferrerNote(props: { check: MarketReferralCheck; t: Translator }) {
  if (props.check.bound === 'registered') {
    const address = scriptHexToBitcoinAddress(props.check.payoutScriptHex, ACTIVE_NETWORK);
    return <p class="market-note" role="status">{props.t('market.boundReferrer', { address })}</p>;
  }
  if (props.check.bound === 'unregistered') {
    return <p class="market-note" role="status">
      {props.t('market.boundReferrerUnregistered', { percent: REFERRER_FEE_BPS / 100 })}
    </p>;
  }
  return null;
}

// What a lot that cannot be bought yet says about its seller's signatures, title and explanation: still being read
// from the nodes (no answer yet is not "waiting for the seller", CTO 2026-11-30), not uploaded yet, or not readable.
export function lotSignatureKeys(presignStatus: BuyPresignStatus | undefined) {
  if (presignStatus === 'waiting') {
    return ['market.waitingForSellerSignatures', 'market.waitingForSellerSignaturesExplanation'] as const;
  }
  if (presignStatus === 'error') return ['market.presignCheckFailed', 'market.presignReadExplanation'] as const;
  return ['market.checkingSellerSignatures', 'market.checkingSellerSignaturesExplanation'] as const;
}

function MarketLotRow(props: {
  lot: MarketLot;
  checked: boolean;
  disabled: boolean;
  trading: boolean;
  presignStatus?: BuyPresignStatus;
  t: Translator;
  onToggle: (key: string) => void;
}) {
  const key = `${props.lot.listingId}:${props.lot.lotIndex}`;
  const unavailable = props.presignStatus !== 'ready' && !props.trading;
  const [signatureTitle, signatureExplanation] = lotSignatureKeys(props.presignStatus);
  return <li class={props.trading || unavailable ? 'market-lot-trading' : ''}>
    <label class="market-lot-main">
      <input type="checkbox" checked={props.checked} disabled={props.disabled}
        onChange={() => props.onToggle(key)} />
      <span class="mono">{formatAtomicZsat(props.lot.valueAtomic)} ZSAT</span>
    </label>
    <span class="mono market-lot-price">{Number(props.lot.priceSats).toLocaleString()} sats</span>
    <div class="market-lot-status">
      {props.trading && <strong>{props.t('market.tradingPending')}</strong>}
      {unavailable && <strong>{props.t(signatureTitle)}</strong>}
      <small>{props.trading ? props.t('market.tradingExplanation') : unavailable
        ? props.t(signatureExplanation)
        : props.t(`market.lotStatus.${props.lot.status}`)}</small>
    </div>
  </li>;
}
