import { describe, expect, it } from 'vitest';
import { mintParameters, mintPaymentQuote, mintStartHeight } from '../src/node/network-params';
import { mintWindowEndHeight } from '../src/mint/mint-start';

// The validator's golden values for the 2026-11-11 signet reset (REA/logs/signet-onchain-checklist.md, section 1 and
// 2, computed by the validator's quoteMintPayment and computeMintCloseHeight with the signet configuration). They are
// the literal checklist numbers: the frontend's quote must reproduce them, not recompute them.
const GOLDEN_QUOTES_SATS: ReadonlyArray<{ sold: number; shares: number; sats: bigint }> = [
  { sold: 0, shares: 1, sats: 90_000n },
  { sold: 0, shares: 2, sats: 180_000n },
  { sold: 0, shares: 3, sats: 279_000n },
  { sold: 1, shares: 3, sats: 288_000n },
  { sold: 0, shares: 20, sats: 2_610_000n },
  { sold: 22, shares: 20, sats: 5_580_000n },
  { sold: 41, shares: 1, sats: 360_000n },
];
const GOLDEN_TOTAL_SATS = 8_550_000n;
const GOLDEN_CLOSE_HEIGHT = 331_124;

describe('signet golden mint values', () => {
  it.each(GOLDEN_QUOTES_SATS)('quotes $shares share(s) with $sold sold at $sats sats', ({ sold, shares, sats }) => {
    expect(mintPaymentQuote(shares, sold, 'signet')).toBe(sats);
  });

  it('collects 8,550,000 sats when all 42 shares sell in three transactions of 20, 20 and 2', () => {
    const { totalShares } = mintParameters('signet');
    expect(totalShares).toBe(42);
    const total = mintPaymentQuote(20, 0, 'signet') + mintPaymentQuote(20, 20, 'signet')
      + mintPaymentQuote(2, 40, 'signet');
    expect(total).toBe(GOLDEN_TOTAL_SATS);
  });

  it('closes the window at 331124 when not sold out', () => {
    expect(mintWindowEndHeight(mintStartHeight('signet'), mintParameters('signet').durationBlocks))
      .toBe(GOLDEN_CLOSE_HEIGHT);
  });
});
