import { describe, expect, it } from 'vitest';
import { MAX_LIST_LOTS } from 'zerosats-validator/consensus/params';
import {
  listingMinimumForRuleVersion, minimumStandardLotZsat, splitIntoStandardLots,
} from '../src/market/list-lot-limits';
import { UNSUPPORTED_RULE_VERSION } from './helpers/unsupported-rule-version';

describe('f3 smallest standard lot at a listing price', () => {
  it('is the smallest of 1, 2, 5 x 10^n ZSAT worth at least 100,000 sats', () => {
    expect(minimumStandardLotZsat(10, 100_000n)).toBe(10_000n);
    expect(minimumStandardLotZsat(15, 100_000n)).toBe(10_000n);
    // 5,000 x 20 = 100,000 sats passes exactly; 5,000 x 19 = 95,000 does not.
    expect(minimumStandardLotZsat(20, 100_000n)).toBe(5_000n);
    expect(minimumStandardLotZsat(19, 100_000n)).toBe(10_000n);
    // 2,000 x 50 = 100,000 passes; 2,000 x 49 = 98,000 does not.
    expect(minimumStandardLotZsat(50, 100_000n)).toBe(2_000n);
    expect(minimumStandardLotZsat(49, 100_000n)).toBe(5_000n);
    expect(minimumStandardLotZsat(100_000, 100_000n)).toBe(1n);
  });
});

describe('minimum lot price by the nodes\' rule version', () => {
  it('reads the validator table for a known rule version', () => {
    expect(listingMinimumForRuleVersion(1)).toEqual({ minimumLotSats: 100_000n });
  });

  it('turns listing off without a usable rule version, never falling back to a default', () => {
    for (const missing of [undefined, null, '1', -1, 1.5, Number.NaN]) {
      expect(listingMinimumForRuleVersion(missing)).toEqual({ reasonCode: 'RULE_VERSION_UNAVAILABLE' });
    }
  });

  it('keeps 100,000 sats under rule version 2, which changes no number (validator 4f68efee0)', () => {
    expect(listingMinimumForRuleVersion(2)).toEqual({ minimumLotSats: 100_000n });
  });

  it('says the page is too old for a rule version the validator does not know', () => {
    expect(listingMinimumForRuleVersion(0)).toEqual({ reasonCode: 'RULE_VERSION_UNSUPPORTED', ruleVersion: 0 });
    expect(listingMinimumForRuleVersion(UNSUPPORTED_RULE_VERSION))
      .toEqual({ reasonCode: 'RULE_VERSION_UNSUPPORTED', ruleVersion: UNSUPPORTED_RULE_VERSION });
  });

  it('moves the smallest standard lot with the minimum lot price', () => {
    // At 20 sats/ZSAT: 5,000 ZSAT is 100,000 sats, enough for a 100,000 minimum but not for 200,000.
    expect(minimumStandardLotZsat(20, 100_000n)).toBe(5_000n);
    expect(minimumStandardLotZsat(20, 200_000n)).toBe(10_000n);
    expect(minimumStandardLotZsat(20, 50_000n)).toBe(5_000n);
    expect(minimumStandardLotZsat(20, 40_000n)).toBe(2_000n);
  });
});

describe('f3 split into the fewest standard lots', () => {
  it('lists whole standard lots and keeps the rest in the wallet', () => {
    expect(splitIntoStandardLots(37_500n, 10_000n)).toEqual({
      lotsZsat: [10_000n, 20_000n], listedZsat: 30_000n, remainderZsat: 7_500n,
    });
    expect(splitIntoStandardLots(80_000n, 10_000n)).toEqual({
      lotsZsat: [10_000n, 20_000n, 50_000n], listedZsat: 80_000n, remainderZsat: 0n,
    });
  });

  it('makes one lot from exactly the smallest size and none from one ZSAT less', () => {
    expect(splitIntoStandardLots(10_000n, 10_000n)).toEqual({
      lotsZsat: [10_000n], listedZsat: 10_000n, remainderZsat: 0n,
    });
    expect(splitIntoStandardLots(9_999n, 10_000n)).toEqual({ lotsZsat: [], listedZsat: 0n, remainderZsat: 9_999n });
  });

  it('uses only sizes from 5,000 up when that is the smallest', () => {
    expect(splitIntoStandardLots(12_000n, 5_000n)).toEqual({
      lotsZsat: [10_000n], listedZsat: 10_000n, remainderZsat: 2_000n,
    });
    expect(splitIntoStandardLots(15_000n, 5_000n)).toEqual({
      lotsZsat: [5_000n, 10_000n], listedZsat: 15_000n, remainderZsat: 0n,
    });
  });

  it('takes a ten apart when sizes start at 2,000, so 11,000 lists in full', () => {
    expect(splitIntoStandardLots(11_000n, 2_000n)).toEqual({
      lotsZsat: [2_000n, 2_000n, 2_000n, 5_000n], listedZsat: 11_000n, remainderZsat: 0n,
    });
    expect(splitIntoStandardLots(21_000n, 2_000n)).toEqual({
      lotsZsat: [2_000n, 2_000n, 2_000n, 5_000n, 10_000n], listedZsat: 21_000n, remainderZsat: 0n,
    });
    expect(splitIntoStandardLots(6_000n, 2_000n).lotsZsat).toEqual([2_000n, 2_000n, 2_000n]);
    expect(splitIntoStandardLots(3_000n, 2_000n)).toEqual({
      lotsZsat: [2_000n], listedZsat: 2_000n, remainderZsat: 1_000n,
    });
  });

  it('keeps the largest lots when the fewest lots exceed the listing cap', () => {
    const split = splitIntoStandardLots(9_999_999n, 1n);
    expect(split.lotsZsat).toHaveLength(MAX_LIST_LOTS);
    expect(split.lotsZsat.slice(-3)).toEqual([2_000_000n, 2_000_000n, 5_000_000n]);
    expect(split.lotsZsat[0]).toBe(2n);
    expect(split.listedZsat).toBe(9_999_997n);
    expect(split.remainderZsat).toBe(2n);
  });

  it('refuses a smallest size that is not a standard size', () => {
    expect(() => splitIntoStandardLots(10_000n, 3_000n)).toThrow(RangeError);
  });
});
