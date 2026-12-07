import type { ApiListing, ApiMarketLot, TransactionSummary } from '../api';
import type { Translator } from '../pages/page-types';
import type { NodeSnapshot } from '../node/snapshot-types';
import { estimateCancelNetworkFee, estimateNetworkFee } from '../fees/network-fee';
import { ANCHOR_REFUND_SATS_PER_SHARE, MAX_BUY_LOTS } from 'zerosats-validator/consensus/params';
import { getNoReferrerPayoutAvailability } from './no-referrer-payout';
import {
  createBuySummary,
  createCancelSummary,
  createListingSummary,
  getBurnAmountAtomic,
  getLotGrossPricesSats,
} from './transaction-summaries';
import type { MarketLot } from '../pages/MarketBuyPanel';
import { canUseMarketReferralCode, type MarketReferralCheck } from './referral-code';
import type { SelectedMarketLot } from '../wallet/node-market-validation';
import { isCancellableLot } from './market-lots';

type MarketTransactionInput = {
  snapshot: NodeSnapshot;
  t: Translator;
  onTransaction?: (summary: TransactionSummary, onConfirmed?: () => void) => void;
  priceSatsPerZsat: number;
  // The standard lots the listing amount splits into (f3); empty when it makes none.
  listingLotsAtomic: bigint[];
  currentPriceSatsPerZsat: number | null;
  privacy: 'full' | 'semi';
  listVoucherRequirement: bigint | null;
  selectedLots: string[];
  lotsAtSelectedPrice: MarketLot[];
  referralCode: string;
  referralCheck: MarketReferralCheck;
  ownListings: ApiListing[];
  marketLots: ApiMarketLot[];
  selectedCancelLots: SelectedMarketLot[];
  onListConfirmed: () => void;
  onBuyConfirmed: () => void;
  onCancelConfirmed: () => void;
  onCancelSelectionNarrowed: (lots: SelectedMarketLot[]) => void;
  onError: (message: string) => void;
};

export function createMarketTransactionHandlers(input: MarketTransactionInput) {
  const submitListing = () => {
    const paymentMode = input.privacy;
    const feeRate = input.snapshot.feeRateSatPerVb;
    const voucherDebitCount = paymentMode === 'full'
      ? input.listVoucherRequirement ?? 0n
      : 0n;
    const parts = input.listingLotsAtomic.length;
    // The submit button stays disabled until the amount makes at least one standard lot.
    if (parts === 0) return;
    const networkFeeSats = estimateNetworkFee(
      'LIST',
      { lotCount: parts },
      feeRate === null ? null : Number(feeRate),
    );
    if (input.currentPriceSatsPerZsat === null) {
      input.onError(input.t('market.burnUnavailable'));
      return;
    }
    const burnAtomic = getBurnAmountAtomic(
      input.listingLotsAtomic,
      input.priceSatsPerZsat,
      input.currentPriceSatsPerZsat,
    );
    const summary = createListingSummary({
      lotsAtomic: input.listingLotsAtomic,
      privacyMode: paymentMode,
      priceSatsPerZsat: BigInt(input.priceSatsPerZsat),
      anchorSats: BigInt(parts) * ANCHOR_REFUND_SATS_PER_SHARE,
      networkFeeSats,
      voucherDebitCount,
      burnAtomic,
      lotGrossPricesSats: getLotGrossPricesSats(input.listingLotsAtomic, input.priceSatsPerZsat),
      copy: getMarketActionCopy(input.t),
    });
    input.onTransaction?.(summary, input.onListConfirmed);
  };

  const submitBuy = () => {
    if (!canUseMarketReferralCode(input.referralCheck.status)) {
      input.onError(input.t(`market.referralStatus.${input.referralCheck.status}`));
      return;
    }
    const payout = getNoReferrerPayoutAvailability();
    const hasReferrer = Boolean(input.referralCheck.payoutScriptHex);
    if (!payout.available && !hasReferrer) {
      input.onError(input.t('market.protocolPayoutUnavailable'));
      return;
    }
    const selected = input.lotsAtSelectedPrice.filter((lot) => input.selectedLots.includes(
      `${lot.listingId}:${lot.lotIndex}`,
    ));
    if (selected.length > MAX_BUY_LOTS) {
      input.onError(input.t('market.buyTooManyLots'));
      return;
    }
    const networkFeeSats = estimateNetworkFee('BUY', {
      lotCount: Math.max(1, selected.length),
      sellerCount: getSellerCount(selected),
    }, input.snapshot.feeRateSatPerVb);
    const summary = createBuySummary({
      lots: selected,
      noReferrerPayoutScriptHex: payout.available ? payout.scriptHex : '',
      noReferrerPayoutAddress: payout.available ? payout.address : '',
      hasReferrer,
      referrerPayoutScriptHex: input.referralCheck.payoutScriptHex,
      referralCode: input.referralCode.trim(),
      networkFeeSats,
      copy: getMarketActionCopy(input.t),
    });
    if ('reasonCode' in summary) {
      const errorKey = summary.reasonCode === 'BUY_BELOW_MINIMUM'
        ? 'market.buyBelowMinimum'
        : summary.reasonCode === 'BUY_TOO_MANY_LOTS'
          ? 'market.buyTooManyLots'
          : 'market.protocolPayoutUnavailable';
      input.onError(input.t(errorKey));
      return;
    }
    input.onTransaction?.(summary, input.onBuyConfirmed);
  };

  const submitCancel = () => {
    const selected = input.selectedCancelLots.filter((lot) => isCancellableLot(
      input.ownListings, lot, input.marketLots,
    ));
    if (selected.length === 0) {
      input.onError(input.t('errors.cancelLotNotOpen'));
      return;
    }
    if (selected.length !== input.selectedCancelLots.length) {
      // Some selected lot cannot be cancelled now (sold, cancelled, or trading). A CANCEL never goes out for fewer lots
      // than the seller chose: the selection shrinks to the lots that still can be cancelled, and the seller submits
      // again after seeing it.
      input.onCancelSelectionNarrowed(selected);
      input.onError(input.t('errors.cancelSelectionNarrowed'));
      return;
    }
    const summary = createCancelSummary(
      selected,
      estimateCancelNetworkFee(selected, input.snapshot.feeRateSatPerVb),
      input.t('market.anchorRefund'),
    );
    input.onTransaction?.(summary, input.onCancelConfirmed);
  };

  return { submitListing, submitBuy, submitCancel };
}

function getSellerCount(lots: readonly MarketLot[]): number {
  return new Set(lots.map((lot) => lot.listingId)).size;
}

function getMarketActionCopy(t: Translator) {
  return {
    seller: t('market.sellerShare'),
    referrer: t('market.referrerShare'),
    protocol: t('market.protocolScript'),
    node: t('market.nodeFeeDestination'),
    anchor: t('market.anchorRefund'),
    listing: t('market.listedZsat'),
    buyerFee: t('market.buyerFixedFee'),
    price: t('market.priceTick'),
    lotCount: t('market.lotCount'),
    lotLabel: t('market.lotLabel'),
    lots: t('market.lots'),
    buyAmount: t('market.selectionTotal.label'),
  };
}
