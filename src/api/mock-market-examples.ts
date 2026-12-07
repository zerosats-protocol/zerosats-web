import { ATOMIC_PER_ZSAT, MIN_BUY_TOTAL_SATS, MIN_LOT_PRICE_SATS } from 'zerosats-validator/consensus/params';
import { lotAmountSats, nextTick, prevTick } from 'zerosats-validator/price-ticks';
import { splitAmountAtomicIntoLots } from '../market/market-lots';
import type { ApiListing, ApiMarketLot } from './types';

export const DEMO_EXAMPLE_LISTING_PREFIX = 'demo-example-listing-';
export const DEMO_EXAMPLE_SELLER_ID = 'demo-example-seller';

export function isDemoExampleLotId(lotId: string): boolean {
  return lotId.startsWith(DEMO_EXAMPLE_LISTING_PREFIX);
}

type OwnedApiListing = ApiListing & { ownerId: string };

export function createDemoExampleListings(
  currentPriceSatsPerZsat: number,
  height: number,
): { listings: OwnedApiListing[]; lots: ApiMarketLot[] } | null {
  const priceLevels = getNearbyPrices(currentPriceSatsPerZsat);
  if (priceLevels === null) return null;
  const minimumLotGrossSats = MIN_LOT_PRICE_SATS > MIN_BUY_TOTAL_SATS
    ? MIN_LOT_PRICE_SATS
    : MIN_BUY_TOTAL_SATS;
  const listings: OwnedApiListing[] = [];
  const lots: ApiMarketLot[] = [];
  priceLevels.forEach((priceSatsPerZsat, index) => {
    const lotCount = 1 + index % 3;
    const amountZsat = (minimumLotGrossSats + BigInt(priceSatsPerZsat) - 1n)
      / BigInt(priceSatsPerZsat);
    const amountAtomic = amountZsat * ATOMIC_PER_ZSAT;
    const listingId = `${DEMO_EXAMPLE_LISTING_PREFIX}${index + 1}`;
    listings.push({
      id: listingId,
      priceSatsPerZsat: BigInt(priceSatsPerZsat),
      amountAtomic: amountAtomic * BigInt(lotCount),
      lotCount,
      status: 'open',
      ownerId: DEMO_EXAMPLE_SELLER_ID,
    });
    addLots(lots, listingId, priceSatsPerZsat, amountAtomic, lotCount, height);
  });
  return { listings, lots };
}

function getNearbyPrices(currentPriceSatsPerZsat: number): number[] | null {
  let lowerPriceSatsPerZsat = currentPriceSatsPerZsat;
  let higherPriceSatsPerZsat = currentPriceSatsPerZsat;
  const prices: number[] = [];
  for (let level = 0; level < 3; level += 1) {
    const nextLowerPriceSatsPerZsat = prevTick(lowerPriceSatsPerZsat);
    if (nextLowerPriceSatsPerZsat === null) return null;
    lowerPriceSatsPerZsat = nextLowerPriceSatsPerZsat;
    prices.push(lowerPriceSatsPerZsat);
    higherPriceSatsPerZsat = nextTick(higherPriceSatsPerZsat);
    prices.push(higherPriceSatsPerZsat);
  }
  return prices;
}

function addLots(
  lots: ApiMarketLot[],
  listingId: string,
  priceSatsPerZsat: number,
  amountAtomic: bigint,
  lotCount: number,
  height: number,
): void {
  const lotAmountsAtomic = splitAmountAtomicIntoLots(amountAtomic * BigInt(lotCount), lotCount);
  for (const [lotIndex, valueAtomic] of lotAmountsAtomic.entries()) {
    lots.push({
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
