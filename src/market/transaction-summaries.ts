import {
  MAX_BUY_LOTS,
  MIN_BUY_TOTAL_SATS,
  ANCHOR_REFUND_SATS_PER_SHARE,
} from 'zerosats-validator/consensus/params';
import { lotAmountSats } from 'zerosats-validator/price-ticks';
import { quoteCurrentPriceListingBurn, scriptHexToBitcoinAddress } from 'zerosats-validator/consensus/browser';
import { ACTIVE_NETWORK } from '../node/network';
import { getValidatorMarketBuyQuote } from './market-policy';
import type { TransactionOutput, TransactionSummary } from '../api/types';
import type { ApiMarketLot } from '../api/types';
import { atomicZsat } from './atomic-zsat';
import { formatAtomicZsat } from './format-atomic-zsat';

export type MarketActionCopy = {
  seller: string;
  referrer: string;
  protocol: string;
  node: string;
  anchor: string;
  listing: string;
  buyerFee: string;
  price: string;
  lotCount: string;
  lotLabel: string;
  lots: string;
  buyAmount: string;
};

export function createListingSummary(input: {
  // The standard lots, smallest first; their sum is the listed amount.
  lotsAtomic: readonly bigint[];
  privacyMode: 'full' | 'semi';
  priceSatsPerZsat: bigint;
  anchorSats: bigint;
  networkFeeSats: bigint | null;
  voucherDebitCount: bigint;
  burnAtomic: bigint;
  lotGrossPricesSats: readonly bigint[];
  copy: MarketActionCopy;
}): TransactionSummary {
  const amountAtomic = input.lotsAtomic.reduce((sum, lot) => sum + lot, 0n);
  const parts = input.lotsAtomic.length;
  const outputs: TransactionOutput[] = [
    {
      destination: input.copy.listing,
      destinationKind: 'label',
      amount: atomicZsat(amountAtomic),
      unit: 'ZSAT',
      purpose: input.copy.listing,
    },
    {
      destination: input.copy.anchor,
      destinationKind: 'label',
      amount: input.anchorSats,
      unit: 'sats',
      purpose: input.copy.anchor,
    },
  ];
  return {
    kind: 'list',
    outputs,
    networkFeeSats: input.networkFeeSats,
    networkFeePayer: input.voucherDebitCount > 0n ? 'node' : 'wallet',
    voucherDebitCount: input.voucherDebitCount,
    burnSats: 0n,
    burnAtomic: input.burnAtomic,
    details: [
      {
        label: input.copy.price,
        value: `${input.priceSatsPerZsat.toLocaleString()} sats/ZSAT`,
      },
      {
        label: input.copy.lotCount,
        value: `${parts} ${parts === 1 ? input.copy.lotLabel : input.copy.lots}`,
      },
      ...input.lotGrossPricesSats.map((grossSats, index) => ({
        label: `${input.copy.lotLabel} ${index + 1}`,
        value: `${formatAtomicZsat(input.lotsAtomic[index].toString())} ZSAT · ${grossSats.toLocaleString()} sats`,
      })),
    ],
    marketPriceSatsPerZsat: input.priceSatsPerZsat,
    marketAmountAtomic: amountAtomic,
    marketParts: parts,
    marketLotsAtomic: [...input.lotsAtomic],
    marketPrivacyMode: input.privacyMode,
  };
}

export function getLotGrossPricesSats(lotsAtomic: readonly bigint[], priceSatsPerZsat: number): bigint[] {
  return lotsAtomic.map((lotAtomic) => lotAmountSats(priceSatsPerZsat, lotAtomic));
}

export function getBurnAmountAtomic(
  lotsAtomic: readonly bigint[],
  priceSatsPerZsat: number,
  currentPriceSatsPerZsat: number,
): bigint {
  if (lotsAtomic.length === 0 || lotsAtomic.some((lotAtomic) => lotAtomic <= 0n)) {
    throw new RangeError('a listing needs at least one lot and every lot must be positive');
  }
  const lots = lotsAtomic.map((lotAtomic) => ({
    valueAtomic: lotAtomic.toString(),
    unitPriceSats: priceSatsPerZsat,
    priceSats: lotAmountSats(priceSatsPerZsat, lotAtomic).toString(),
  }));
  const quote = quoteCurrentPriceListingBurn({
    currentPrice: currentPriceSatsPerZsat,
    lots,
  });
  return BigInt(quote.sellerBurnAtomic);
}

export function createBuySummary(input: {
  lots: readonly Pick<ApiMarketLot, 'listingId' | 'lotIndex' | 'priceSats' | 'valueAtomic' | 'unitPriceSats'>[];
  noReferrerPayoutScriptHex: string;
  noReferrerPayoutAddress?: string;
  hasReferrer: boolean;
  referrerPayoutScriptHex?: string;
  referralCode?: string;
  networkFeeSats: bigint | null;
  copy: MarketActionCopy;
}): TransactionSummary | {
  reasonCode:
    | 'BUY_BELOW_MINIMUM'
    | 'BUY_TOO_MANY_LOTS'
    | 'PROTOCOL_PAYOUT_SCRIPT_NOT_CONFIGURED';
} {
  if (input.lots.length > MAX_BUY_LOTS) return { reasonCode: 'BUY_TOO_MANY_LOTS' };
  if (!input.hasReferrer && !input.noReferrerPayoutScriptHex) {
    return { reasonCode: 'PROTOCOL_PAYOUT_SCRIPT_NOT_CONFIGURED' };
  }
  const grossSats = input.lots.reduce((sum, lot) => sum + BigInt(lot.priceSats), 0n);
  if (grossSats < MIN_BUY_TOTAL_SATS) return { reasonCode: 'BUY_BELOW_MINIMUM' };

  const unitPrices = new Set(input.lots.map((lot) => lot.unitPriceSats));
  const commonUnitPrice = unitPrices.size === 1 ? BigInt(input.lots[0].unitPriceSats) : undefined;
  const quote = getValidatorMarketBuyQuote({
    lotGrossSats: input.lots.map((lot) => BigInt(lot.priceSats)),
    hasReferrer: input.hasReferrer,
  });
  const outputs = quote.outputs.map((output): TransactionOutput => {
    if (output.role === 'seller') {
      return {
        destination: input.copy.seller,
        destinationKind: 'label',
        amount: output.sats,
        unit: 'sats',
        purpose: input.copy.seller,
      };
    }
    if (output.role === 'anchor_refund') {
      return {
        destination: input.copy.anchor,
        destinationKind: 'label',
        amount: output.sats,
        unit: 'sats',
        purpose: `${input.copy.anchor} ${Number(output.index) + 1}`,
      };
    }
    if (output.role === 'referrer') {
      return {
        destination: input.referrerPayoutScriptHex ?? input.copy.referrer,
        destinationKind: input.referrerPayoutScriptHex ? 'script' : 'label',
        ...(input.referrerPayoutScriptHex ? {
          displayDestination: scriptHexToBitcoinAddress(input.referrerPayoutScriptHex, ACTIVE_NETWORK),
        } : {}),
        amount: output.sats,
        unit: 'sats',
        purpose: input.copy.referrer,
      };
    }
    if (output.role === 'no_referrer') {
      return {
        destination: input.noReferrerPayoutScriptHex,
        destinationKind: 'script',
        ...(input.noReferrerPayoutAddress
          ? { displayDestination: input.noReferrerPayoutAddress }
          : {}),
        amount: output.sats,
        unit: 'sats',
        purpose: input.copy.protocol,
      };
    }
    if (output.role === 'node_fee') {
      return {
        destination: input.copy.node,
        destinationKind: 'label',
        amount: output.sats,
        unit: 'sats',
        purpose: input.copy.node,
      };
    }
    if (output.role === 'node_fixed_fee') {
      return {
        destination: input.copy.node,
        destinationKind: 'label',
        amount: output.sats,
        unit: 'sats',
        purpose: input.copy.buyerFee,
      };
    }
    throw new Error(`Unsupported validator market output role: ${output.role}`);
  });
  const amountAtomic = input.lots.reduce((sum, lot) => sum + BigInt(lot.valueAtomic), 0n);
  return {
    kind: 'buy',
    outputs,
    // f2: the confirmation shows what the lots add up to, which can differ from the amount typed.
    details: [
      { label: input.copy.buyAmount, value: `${formatAtomicZsat(amountAtomic.toString())} ZSAT` },
      {
        label: input.copy.lotCount,
        value: `${input.lots.length} ${input.lots.length === 1 ? input.copy.lotLabel : input.copy.lots}`,
      },
    ],
    networkFeeSats: input.networkFeeSats,
    networkFeePayer: 'wallet',
    burnSats: 0n,
    marketLotIds: input.lots.map((lot) => `${lot.listingId}:${lot.lotIndex}`),
    marketLotValuesAtomic: input.lots.map((lot) => lot.valueAtomic),
    marketReferralCode: input.referralCode ?? '',
    // What this page shows as a pending buy until the scan sees it; the scanned notes replace it on confirmation.
    marketAmountAtomic: amountAtomic,
    marketGrossSats: grossSats,
    ...(commonUnitPrice === undefined ? {} : { marketPriceSatsPerZsat: commonUnitPrice }),
  };
}

export function createCancelSummary(
  selectedLots: readonly { listingTxid: string; lotIndex: number }[],
  networkFeeSats: bigint | null,
  destination: string,
): TransactionSummary {
  return {
    kind: 'cancel',
    outputs: [{
      destination,
      destinationKind: 'label',
      amount: BigInt(selectedLots.length) * ANCHOR_REFUND_SATS_PER_SHARE,
      unit: 'sats',
      purpose: destination,
    }],
    networkFeeSats,
    networkFeePayer: 'wallet',
    burnSats: 0n,
    marketCancelLots: [...selectedLots],
    details: selectedLots.map((lot) => ({
      label: destination,
      value: `${lot.listingTxid}:${lot.lotIndex}`,
    })),
  };
}

