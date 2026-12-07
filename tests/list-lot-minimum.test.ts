import { describe, expect, it } from 'vitest';
import { ATOMIC_PER_ZSAT, GENESIS_RULE_VERSION, minLotPriceSatsForRuleVersion } from 'zerosats-validator/consensus/params';
import { assertListLotsMeetMinimum } from '../src/market/list-lot-limits';
import { failedState } from '../src/wallet/node-transactions';
import { getMessage, loadLocale, type Locale } from '../src/i18n';

const unitPriceSats = 10;
// The genesis rule version's minimum lot price, from the validator's per-version table.
const MIN_LOT_PRICE_SATS = minLotPriceSatsForRuleVersion(GENESIS_RULE_VERSION);
// The least whole-ZSAT lot that reaches the minimum lot price at that unit price.
const minimumLotZsat = MIN_LOT_PRICE_SATS / BigInt(unitPriceSats);
const lotOf = (zsat: bigint) => ({ unitPriceSats, valueAtomic: zsat * ATOMIC_PER_ZSAT });

describe('LIST precheck for the minimum lot price', () => {
  it('reads 100,000 sats for the genesis rule version', () => {
    expect(MIN_LOT_PRICE_SATS).toBe(100_000n);
  });

  it('accepts lots worth the minimum or more and refuses any lot below it', () => {
    expect(() => assertListLotsMeetMinimum([lotOf(minimumLotZsat)], MIN_LOT_PRICE_SATS)).not.toThrow();
    expect(() => assertListLotsMeetMinimum([lotOf(minimumLotZsat * 3n), lotOf(minimumLotZsat)], MIN_LOT_PRICE_SATS)).not.toThrow();
    expect(() => assertListLotsMeetMinimum([lotOf(minimumLotZsat - 1n)], MIN_LOT_PRICE_SATS)).toThrow(/minimum lot price/);
    expect(() => assertListLotsMeetMinimum([lotOf(minimumLotZsat), lotOf(minimumLotZsat - 1n)], MIN_LOT_PRICE_SATS))
      .toThrow(/minimum lot price/);
  });

  it('fails with a code and the validator minimum, shown with its own message', () => {
    let caught: unknown;
    try { assertListLotsMeetMinimum([lotOf(minimumLotZsat - 1n)], MIN_LOT_PRICE_SATS); } catch (error) { caught = error; }
    expect(caught).toMatchObject({ code: 'LIST_LOT_BELOW_MINIMUM', minimumSats: MIN_LOT_PRICE_SATS.toString() });
    expect(failedState(caught)).toEqual({ status: 'failed', reason: {
      code: 'LIST_LOT_BELOW_MINIMUM',
      messageKey: 'errors.listLotBelowMinimum',
      values: { minimumSats: Number(MIN_LOT_PRICE_SATS).toLocaleString('en') },
    } });
  });

  it.each(['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'] as Locale[])('has copy with the minimum placeholder in %s', async (locale) => {
    await loadLocale(locale);
    expect(getMessage(locale, 'errors.listLotBelowMinimum')).toContain('{minimumSats}');
  });

  it('tells a Chinese user the lot cannot be listed alone and what to do', async () => {
    await loadLocale('zh-CN');
    const minimum = Number(MIN_LOT_PRICE_SATS).toLocaleString('en');
    const text = getMessage('zh-CN', 'errors.listLotBelowMinimum').replace('{minimumSats}', minimum);
    expect(text).toBe(`这包按现价不足 ${minimum} sats，暂时不能单独挂出；可以合并多份或等价格上涨。`);
  });
});
