import { MAX_LIST_LOTS, minLotPriceSatsForRuleVersion } from 'zerosats-validator/consensus/params';
import { ATOMIC_PER_ZSAT, lotAmountSats } from 'zerosats-validator/price-ticks';

// Front end only, no consensus change: a listing offers only standard lot sizes of
// 1, 2 or 5 x 10^n whole ZSAT, so lots at one price come in few sizes and add up to round amounts. The smallest size
// on offer is the smallest standard size worth at least MIN_LOT_PRICE_SATS at the listing price.
export const STANDARD_LOT_MANTISSAS = [1n, 2n, 5n] as const;

export type ListingMinimum =
  | { minimumLotSats: bigint }
  | { reasonCode: 'RULE_VERSION_UNAVAILABLE' }
  | { reasonCode: 'RULE_VERSION_UNSUPPORTED'; ruleVersion: number };

// The minimum lot price is a consensus value per rule version (validator e67b19895; ENCODING.md
// "Market minimums by rule version"). It is read for the rule version the nodes report in /status. Without that
// version the minimum is unknown, so nothing may be listed; a version this validator does not know means the page is
// older than the network (AGENTS.md §10: say so, never guess).
export function listingMinimumForRuleVersion(ruleVersion: unknown): ListingMinimum {
  if (typeof ruleVersion !== 'number' || !Number.isSafeInteger(ruleVersion) || ruleVersion < 0) {
    return { reasonCode: 'RULE_VERSION_UNAVAILABLE' };
  }
  try {
    return { minimumLotSats: minLotPriceSatsForRuleVersion(ruleVersion) };
  } catch (error) {
    if (error instanceof RangeError) return { reasonCode: 'RULE_VERSION_UNSUPPORTED', ruleVersion };
    throw error;
  }
}

export function minimumStandardLotZsat(priceSatsPerZsat: number, minimumLotSats: bigint): bigint {
  if (minimumLotSats < 0n) throw new RangeError('minimum lot price must be non-negative');
  for (let power = 1n; ; power *= 10n) {
    for (const mantissa of STANDARD_LOT_MANTISSAS) {
      const lotZsat = mantissa * power;
      if (lotAmountSats(priceSatsPerZsat, lotZsat * ATOMIC_PER_ZSAT) >= minimumLotSats) return lotZsat;
    }
  }
}

export type StandardLotSplit = {
  // Smallest first, so lot 1 is the smallest lot of the listing.
  lotsZsat: bigint[];
  listedZsat: bigint;
  // What no standard lot can carry; it is not listed and stays in the wallet.
  remainderZsat: bigint;
};

// The fewest standard lots, none below `minimumLotZsat`, that list as much of the amount as possible.
export function splitIntoStandardLots(
  amountZsat: bigint,
  minimumLotZsat: bigint,
  maxLots = MAX_LIST_LOTS,
): StandardLotSplit {
  if (amountZsat < 0n) throw new RangeError('listing amount must be non-negative');
  const { mantissa: minimumMantissa, power: unitZsat } = standardLotParts(minimumLotZsat);
  // Work in units of the smallest decade on offer; anything below one unit cannot be listed.
  const units = amountZsat / unitZsat;
  let best: { listedUnits: bigint; lotsUnits: bigint[] } | null = null;
  // Only the lowest decade can need a ten taken from above: with sizes 2 and 5, 11 lists in full as 5 + 2 + 2 + 2 but
  // not as 10 + 1. Every higher decade has sizes 1, 2 and 5, where taking the largest size first gives the fewest lots.
  for (const borrowedTens of [0n, 1n]) {
    const tens = units / 10n - borrowedTens;
    if (tens < 0n) continue;
    const low = splitLowDecade(units - tens * 10n, minimumMantissa);
    const lotsUnits = [...largestStandardFirst(tens).map((lot) => lot * 10n), ...low.lotsUnits];
    const listedUnits = tens * 10n + low.listedUnits;
    if (best === null || listedUnits > best.listedUnits
      || listedUnits === best.listedUnits && lotsUnits.length < best.lotsUnits.length) {
      best = { listedUnits, lotsUnits };
    }
  }
  // A listing holds at most MAX_LIST_LOTS lots: the largest are kept and the rest stays in the wallet.
  const lotsZsat = best!.lotsUnits.sort((left, right) => (left < right ? 1 : left > right ? -1 : 0))
    .slice(0, maxLots).reverse().map((lot) => lot * unitZsat);
  const listedZsat = lotsZsat.reduce((sum, lot) => sum + lot, 0n);
  return { lotsZsat, listedZsat, remainderZsat: amountZsat - listedZsat };
}

function standardLotParts(lotZsat: bigint): { mantissa: bigint; power: bigint } {
  for (let power = 1n; power <= lotZsat; power *= 10n) {
    const mantissa = STANDARD_LOT_MANTISSAS.find((candidate) => candidate * power === lotZsat);
    if (mantissa !== undefined) return { mantissa, power };
  }
  throw new RangeError('minimum lot must be a standard size of 1, 2 or 5 x 10^n ZSAT');
}

// The lowest decade (under 20 units) with sizes 1, 2 and 5 from `minimumMantissa` up: most listed, then fewest lots.
function splitLowDecade(units: bigint, minimumMantissa: bigint): { listedUnits: bigint; lotsUnits: bigint[] } {
  const allows = (mantissa: bigint) => mantissa >= minimumMantissa;
  let best = { listedUnits: 0n, lotsUnits: [] as bigint[] };
  for (let fives = 0n; fives * 5n <= units && (fives === 0n || allows(5n)); fives += 1n) {
    for (let twos = 0n; fives * 5n + twos * 2n <= units && (twos === 0n || allows(2n)); twos += 1n) {
      const ones = allows(1n) ? units - fives * 5n - twos * 2n : 0n;
      const listedUnits = fives * 5n + twos * 2n + ones;
      const lotCount = fives + twos + ones;
      if (listedUnits > best.listedUnits
        || listedUnits === best.listedUnits && lotCount < BigInt(best.lotsUnits.length)) {
        best = { listedUnits, lotsUnits: [...repeat(5n, fives), ...repeat(2n, twos), ...repeat(1n, ones)] };
      }
    }
  }
  return best;
}

function largestStandardFirst(units: bigint): bigint[] {
  const lots: bigint[] = [];
  let left = units;
  let power = 1n;
  while (power * 10n <= left) power *= 10n;
  for (; power >= 1n && left > 0n; power /= 10n) {
    for (const mantissa of [...STANDARD_LOT_MANTISSAS].reverse()) {
      while (left >= mantissa * power) {
        lots.push(mantissa * power);
        left -= mantissa * power;
      }
    }
  }
  return lots;
}

function repeat(value: bigint, count: bigint): bigint[] {
  return Array.from({ length: Number(count) }, () => value);
}

// Whether the wallet's available ZSAT is less than the smallest lot on offer at the listing price, so nothing can be
// listed at this price yet (for example one 9,000 ZSAT share while the smallest standard lot is 10,000 ZSAT). Unknown
// until the balance has loaded, and while the nodes' rule version (so the smallest lot) is unknown.
export function balanceBelowSmallestLot(availableZsat: bigint | null, minimumLotZsat: bigint | null): boolean {
  return availableZsat !== null && minimumLotZsat !== null && availableZsat < minimumLotZsat;
}

// The validator refuses a listing with a lot worth less than the rule version's minimum lot price at its price
// (lot ZSAT x unit price). Checked before anything is signed, so the user sees the reason instead of a builder error.
export function assertListLotsMeetMinimum(
  lots: readonly { unitPriceSats: number; valueAtomic: string | bigint }[],
  minimumLotSats: bigint,
): void {
  if (lots.some((lot) => lotAmountSats(lot.unitPriceSats, lot.valueAtomic) < minimumLotSats)) {
    throw Object.assign(new RangeError('a listing lot is worth less than the minimum lot price'), {
      code: 'LIST_LOT_BELOW_MINIMUM',
      minimumSats: minimumLotSats.toString(),
    });
  }
}
