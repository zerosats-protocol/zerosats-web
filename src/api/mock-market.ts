import {
  ATOMIC_PER_ZSAT,
  ANCHOR_REFUND_SATS_PER_SHARE,
  MAX_BUY_LOTS,
  MAX_LIST_LOTS,
  MIN_BUY_TOTAL_SATS,
  MIN_LOT_PRICE_SATS,
  STATUS_DIGEST_INTERVAL_BLOCKS,
} from 'zerosats-validator/consensus/params';
import { isTick, lotAmountSats } from 'zerosats-validator/price-ticks';
import type { ApiListing, ApiMarketLot, TransactionKind, TransactionSummary } from './types';

export interface MockMarketStatusSummary {
  recentTrades: Array<{ priceSatsPerZsat: number; lotCount: number; height: number }>;
  volume24hSats: bigint;
  cumulativeBurnAtomic: bigint;
}

type ConfirmedMockTrade = {
  priceSatsPerZsat: number;
  lotCount: number;
  height: number;
  volumeSats: bigint;
};

export type MockMarketInitialData = {
  listings: Array<ApiListing & { ownerId: string }>;
  lots: ApiMarketLot[];
};

export class MockMarketStore {
  private listings: Array<ApiListing & { ownerId: string }> = [];
  private lots: ApiMarketLot[] = [];
  private confirmedTrades: ConfirmedMockTrade[] = [];
  private cumulativeBurnAtomic = 0n;
  private nextListingId = 1;
  private activeWallet = 'wallet-1';

  setActiveWallet(walletId: string): void {
    this.activeWallet = walletId;
  }

  getOpenLots(): ApiMarketLot[] {
    return this.lots.filter((lot) => lot.status === 'open').map((lot) => ({ ...lot }));
  }

  getListings(): ApiListing[] {
    return this.listings.filter((listing) => listing.ownerId === this.activeWallet)
      .map(({ ownerId: _ownerId, ...listing }) => ({
        ...listing,
        lots: this.lots.filter((lot) => lot.listingId === listing.id).map((lot) => ({
          lotIndex: lot.lotIndex, valueAtomic: lot.valueAtomic, status: lot.status,
        })),
      }));
  }

  getStatusSummary(height: number): MockMarketStatusSummary {
    const recentWindowStart = height - STATUS_DIGEST_INTERVAL_BLOCKS;
    const tradesInLastDay = this.confirmedTrades.filter((trade) => (
      trade.height > recentWindowStart && trade.height <= height
    ));
    const volume24hSats = tradesInLastDay.reduce((total, trade) => total + trade.volumeSats, 0n);
    const recentTrades = this.confirmedTrades.slice(-10).reverse().map((trade) => ({
      priceSatsPerZsat: trade.priceSatsPerZsat,
      lotCount: trade.lotCount,
      height: trade.height,
    }));

    return {
      recentTrades,
      volume24hSats,
      cumulativeBurnAtomic: this.cumulativeBurnAtomic,
    };
  }

  validate(
    kind: TransactionKind,
    summary: TransactionSummary,
    availableBalanceZsat: bigint,
  ): string | null {
    if (kind === 'list') return this.validateListing(summary, availableBalanceZsat);
    if (kind === 'buy') return this.validateBuy(summary);
    if (kind === 'cancel') return this.validateCancel(summary);
    return null;
  }

  areLotsOpen(lotIds: readonly string[]): boolean {
    return areSelectedLotsBuyable(lotIds, this.lots);
  }

  confirm(kind: TransactionKind, summary: TransactionSummary, height: number): void {
    if (kind === 'list') {
      this.cumulativeBurnAtomic += summary.burnAtomic ?? 0n;
      this.addListing(summary, height);
    }
    if (kind === 'buy') {
      this.recordConfirmedBuy(summary, height);
      this.cumulativeBurnAtomic += summary.burnAtomic ?? 0n;
      this.fillLots(summary.marketLotIds ?? []);
    }
    if (kind === 'cancel') this.cancelListings(summary.marketCancelLots ?? []);
  }

  getSelectedLotAmountAtomic(lotIds: readonly string[]): bigint {
    return this.lots.reduce((total, lot) => (
      lotIds.includes(`${lot.listingId}:${lot.lotIndex}`)
        ? total + BigInt(lot.valueAtomic)
        : total
    ), 0n);
  }

  getCancelableAmountAtomic(selectedLots: readonly { listingTxid: string; lotIndex: number }[]): bigint {
    return this.lots.reduce((total, lot) => (
      selectedLots.some((selected) => selected.listingTxid === lot.listingId
        && selected.lotIndex === lot.lotIndex)
        ? total + BigInt(lot.valueAtomic)
        : total
    ), 0n);
  }

  clear(): void {
    this.listings = [];
    this.lots = [];
    this.confirmedTrades = [];
    this.cumulativeBurnAtomic = 0n;
    this.nextListingId = 1;
  }

  addInitialData(data: MockMarketInitialData): void {
    this.listings.push(...data.listings.map((listing) => ({ ...listing })));
    this.lots.push(...data.lots.map((lot) => ({ ...lot })));
  }

  removeListingsByOwner(ownerId: string): void {
    const listingIds = this.listings
      .filter((listing) => listing.ownerId === ownerId)
      .map((listing) => listing.id);
    this.listings = this.listings.filter((listing) => !listingIds.includes(listing.id));
    this.lots = this.lots.filter((lot) => !listingIds.includes(lot.listingId));
  }

  private recordConfirmedBuy(summary: TransactionSummary, height: number): void {
    const selectedLotIds = summary.marketLotIds ?? [];
    const selectedLots = this.lots.filter((lot) => selectedLotIds.includes(
      `${lot.listingId}:${lot.lotIndex}`,
    ));
    if (selectedLots.length === 0) return;

    const volumeSats = selectedLots.reduce((total, lot) => total + BigInt(lot.priceSats), 0n);
    const priceSatsPerZsat = Number(
      summary.marketPriceSatsPerZsat ?? BigInt(selectedLots[0].unitPriceSats),
    );
    this.confirmedTrades.push({
      priceSatsPerZsat,
      lotCount: selectedLots.length,
      height,
      volumeSats,
    });
  }

  private validateListing(summary: TransactionSummary, availableBalanceZsat: bigint): string | null {
    const priceSatsPerZsat = Number(summary.marketPriceSatsPerZsat ?? 0n);
    const lotCount = summary.marketParts ?? 0;
    const amountAtomic = summary.marketAmountAtomic ?? 0n;
    if (amountAtomic > 0n && amountAtomic % ATOMIC_PER_ZSAT === 0n
      && amountAtomic / ATOMIC_PER_ZSAT > availableBalanceZsat) {
      return 'MOCK_INSUFFICIENT_ZSAT_FOR_LISTING';
    }
    if (!Number.isSafeInteger(priceSatsPerZsat) || !isTick(priceSatsPerZsat)
      || !Number.isSafeInteger(lotCount) || lotCount < 1 || lotCount > MAX_LIST_LOTS
      || amountAtomic <= 0n || amountAtomic % ATOMIC_PER_ZSAT !== 0n) {
      return 'MOCK_INVALID_MARKET_SUMMARY';
    }
    const lotsAtomic = summary.marketLotsAtomic ?? [];
    const expectedAnchorSats = BigInt(lotCount) * ANCHOR_REFUND_SATS_PER_SHARE;
    const hasExpectedAnchor = lotsAtomic.length === lotCount && summary.outputs.some((output) => (
      output.unit === 'sats' && output.amount === expectedAnchorSats
    ));
    const listingOutputs = summary.outputs.filter((output) => output.unit === 'ZSAT');
    if (!hasExpectedAnchor || listingOutputs.length !== 1
      || listingOutputs[0].amount !== amountAtomic
      || lotsAtomic.reduce((sum, lot) => sum + lot, 0n) !== amountAtomic) return 'MOCK_INVALID_MARKET_SUMMARY';
    for (const lotAtomic of lotsAtomic) {
      if (lotAmountSats(priceSatsPerZsat, lotAtomic) < MIN_LOT_PRICE_SATS) {
        return 'MOCK_INVALID_MARKET_SUMMARY';
      }
    }
    return null;
  }

  private validateBuy(summary: TransactionSummary): string | null {
    const selectedLotIds = summary.marketLotIds ?? [];
    if (selectedLotIds.length < 1 || selectedLotIds.length > MAX_BUY_LOTS) {
      return 'MOCK_INVALID_BUY';
    }
    const selectedLots = this.lots.filter((lot) => selectedLotIds.includes(
      `${lot.listingId}:${lot.lotIndex}`,
    ));
    const grossSats = selectedLots.reduce((total, lot) => total + BigInt(lot.priceSats), 0n);
    if (selectedLots.length !== selectedLotIds.length || grossSats < MIN_BUY_TOTAL_SATS) {
      return 'MOCK_INVALID_BUY';
    }
    return null;
  }

  private validateCancel(summary: TransactionSummary): string | null {
    const selectedLots = summary.marketCancelLots ?? [];
    const selectedIds = selectedLots.map((lot) => `${lot.listingTxid}:${lot.lotIndex}`);
    const expectedAnchorSats = BigInt(selectedLots.length) * ANCHOR_REFUND_SATS_PER_SHARE;
    const hasExpectedAnchor = summary.outputs.some((output) => (
      output.unit === 'sats' && output.amount === expectedAnchorSats
    ));
    if (selectedLots.length < 1 || new Set(selectedIds).size !== selectedLots.length
      || selectedLots.some((selected) => (
        !this.lots.some((lot) => lot.listingId === selected.listingTxid
          && lot.lotIndex === selected.lotIndex && lot.status === 'open'
          && this.listings.some((listing) => listing.id === lot.listingId
            && listing.ownerId === this.activeWallet))
      )) || !hasExpectedAnchor) return 'MOCK_INVALID_MARKET_SUMMARY';
    return null;
  }

  private addListing(summary: TransactionSummary, height: number): void {
    const priceSatsPerZsat = Number(summary.marketPriceSatsPerZsat ?? 0n);
    const amountAtomic = summary.marketAmountAtomic ?? 0n;
    const lotCount = summary.marketParts ?? 0;
    const listingId = `mock-listing-${this.nextListingId}`;
    this.nextListingId += 1;
    this.listings.unshift({
      id: listingId,
      priceSatsPerZsat: BigInt(priceSatsPerZsat),
      amountAtomic,
      lotCount,
      status: 'open',
      ownerId: this.activeWallet,
    });
    const lotAmountsAtomic = summary.marketLotsAtomic ?? [];
    for (const [lotIndex, valueAtomic] of lotAmountsAtomic.entries()) {
      this.lots.unshift({
        listingId,
        lotIndex,
        valueAtomic: valueAtomic.toString(),
        priceSats: lotAmountSats(priceSatsPerZsat, valueAtomic).toString(),
        unitPriceSats: priceSatsPerZsat,
        status: 'open',
        height,
        txIndex: 0,
      });
    }
  }

  private fillLots(lotIds: readonly string[]): void {
    this.lots.forEach((lot) => {
      if (lotIds.includes(`${lot.listingId}:${lot.lotIndex}`)) lot.status = 'filled';
    });
    this.refreshListingStatuses();
  }

  private cancelListings(selectedLots: readonly { listingTxid: string; lotIndex: number }[]): void {
    this.lots.forEach((lot) => {
      const listing = this.listings.find((item) => item.id === lot.listingId);
      if (selectedLots.some((selected) => selected.listingTxid === lot.listingId
        && selected.lotIndex === lot.lotIndex) && listing?.ownerId === this.activeWallet
        && lot.status === 'open') lot.status = 'cancelled';
    });
    this.refreshListingStatuses();
  }

  private refreshListingStatuses(): void {
    this.listings.forEach((listing) => {
      const listingLots = this.lots.filter((lot) => lot.listingId === listing.id);
      if (listingLots.length === 0) return;
      const openLots = listingLots.filter((lot) => lot.status === 'open');
      listing.lotCount = openLots.length;
      listing.amountAtomic = openLots.reduce((total, lot) => total + BigInt(lot.valueAtomic), 0n);
      if (openLots.length > 0) {
        listing.status = 'open';
      } else if (listingLots.some((lot) => lot.status === 'cancelled')) {
        listing.status = 'cancelled';
      } else if (listingLots.some((lot) => lot.status === 'filled')) {
        listing.status = 'filled';
      } else {
        listing.status = 'cancelled';
      }
    });
  }
}

export function areSelectedLotsBuyable(
  lotIds: readonly string[],
  currentLots: readonly ApiMarketLot[],
): boolean {
  const selectedIds = new Set(lotIds);
  if (selectedIds.size !== lotIds.length) return false;
  const selectedLots = currentLots.filter((lot) => (
    selectedIds.has(`${lot.listingId}:${lot.lotIndex}`)
  ));
  return selectedLots.length === lotIds.length
    && selectedLots.every((lot) => lot.status === 'open');
}
