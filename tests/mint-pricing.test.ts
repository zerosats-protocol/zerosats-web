import { describe, expect, it } from 'vitest';
import { getMintPricing } from '../src/mint/pricing';
import { mintParameters } from '../src/node/network-params';
import { ATOMIC_PER_SHARE, ATOMIC_PER_ZSAT, MAX_BUY_LOTS, REFERRAL_REWARD_ATOMIC_PER_SHARE, ZSAT_PER_SHARE,
  VOUCHER_PRICE_SATS, VOUCHERS_PER_MINT } from 'zerosats-validator/consensus';
import { selectLotsForAmount } from '../src/market/order-selection';
import { formatAtomicZsat } from '../src/market/format-atomic-zsat';
import { getMessage, getPluralCategory, loadLocale } from '../src/i18n';

const { stageShares, stageUnitPricesSatsPerZsat: stagePrices } = mintParameters();
const satsPerShare = (stage: number) => BigInt(stagePrices[stage - 1]) * ZSAT_PER_SHARE;
const soldAtStageStart = (stage: number) => stageShares * (stage - 1);

describe('validator mint stage pricing', () => {
  it('shows stage 1 at its unit price and the unit price times the share amount per share', () => {
    const pricing = getMintPricing(0, 1);

    expect(pricing.stageView.currentStage).toBe(1);
    expect(pricing.stageView.stages).toHaveLength(stagePrices.length);
    expect(pricing.remainingShares).toBe(stageShares);
    expect(pricing.nextStage?.priceSatsPerZsat).toBe(stagePrices[1]);
    expect(pricing.stageView.stages[0]).toMatchObject({
      stage: 1,
      priceSatsPerZsat: stagePrices[0],
      priceSatsPerShare: Number(satsPerShare(1)),
    });
  });

  it.each([11, 12, 21])('shows stage %i at its unit price and per-share price', (stage) => {
    const pricing = getMintPricing(soldAtStageStart(stage), 1);

    expect(pricing.stageView.currentStage).toBe(stage);
    expect(pricing.stageView.stages[stage - 1]).toMatchObject({
      stage,
      priceSatsPerZsat: stagePrices[stage - 1],
      priceSatsPerShare: Number(satsPerShare(stage)),
    });
  });

  it('quotes three shares in stage 1 as three shares at the stage 1 price', () => {
    expect(getMintPricing(0, 3).mintCostSats).toBe(3n * satsPerShare(1));
    const voucherFeeSats = VOUCHER_PRICE_SATS * BigInt(VOUCHERS_PER_MINT);
    expect(getMintPricing(0, 3).mintCostSats + voucherFeeSats).toBe(3n * satsPerShare(1) + voucherFeeSats);
  });

  it('formats the no-referrer reward as the validator reward per share', () => {
    expect(formatAtomicZsat(REFERRAL_REWARD_ATOMIC_PER_SHARE.toString()))
      .toBe(formatAtomicZsat((ATOMIC_PER_SHARE / 9n).toString()));
    expect(REFERRAL_REWARD_ATOMIC_PER_SHARE * 9n).toBe(ATOMIC_PER_SHARE);
  });

  it('caps BUY selection at the validator lot limit', () => {
    const lots = Array.from({ length: MAX_BUY_LOTS + 1 }, (_, index) => ({
      listingId: `lot-${index}`,
      lotIndex: 0,
      valueAtomic: ATOMIC_PER_ZSAT.toString(),
      height: index,
      txIndex: 0,
    }));
    // Keep the age order (each shuffle step swaps a lot with itself) so the cap is visible as the newest lot left out.
    const selection = selectLotsForAmount(lots, MAX_BUY_LOTS + 1, { randomIndex: (size) => size - 1 });

    expect(selection.under?.keys).toHaveLength(20);
    expect(selection.under?.keys.at(-1)).toBe('lot-19:0');
    expect(selection.under?.keys).not.toContain('lot-20:0');
    expect(selection.lotsNeeded).toBe(21);
  });

  it('renders the review summary as two shares times the validator share amount', () => {
    const total = (ZSAT_PER_SHARE * 2n).toLocaleString('en');
    const text = getMessage('en', 'mint.reviewSummary')
      .replace('{count}', '2')
      .replace('{total}', total);

    expect(text).toBe(`You will mint ${total} ZSAT (2 shares). Claim it on the claim page after minting ends.`);
  });

  it('shows the exact demo mode mint notice', async () => {
    await loadLocale('zh-CN');
    expect(getMessage('zh-CN', 'mint.mock')).toBe('演示模式：尚未连接交易创建和广播。');
  });

  it('selects one/other mint quote copy with Intl plural rules', () => {
    expect(getPluralCategory('en', 1)).toBe('one');
    expect(getPluralCategory('en', 2)).toBe('other');
    expect(getPluralCategory('zh-CN', 2)).toBe('other');
  });

  it('quotes three shares across the first stage boundary at each share\'s own stage price', () => {
    expect(getMintPricing(stageShares - 1, 3).mintCostSats).toBe(satsPerShare(1) + 2n * satsPerShare(2));
  });
});
