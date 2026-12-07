import { describe, expect, it } from 'vitest';
import { getMockSnapshot } from '../src/api/mock-api';
import { createMarketTransactionHandlers } from '../src/market/use-market-transactions';
import { canUseMarketReferralCode, getMarketReferralCodeStatus } from '../src/market/referral-code';

describe('market referral code handling', () => {
  it('treats an empty value as no referrer', () => {
    expect(getMarketReferralCodeStatus('   ', 'regtest')).toBe('empty');
  });

  it('blocks an invalid format and permits an empty code', () => {
    expect(getMarketReferralCodeStatus('x', 'regtest')).toBe('invalid-format');
    expect(canUseMarketReferralCode('invalid-format')).toBe(false);
    expect(canUseMarketReferralCode('empty')).toBe(true);
    expect(canUseMarketReferralCode('available')).toBe(true);
  });

  it('blocks buying with an unverified code before the protocol script fallback', () => {
    let errorMessage = '';
    const handlers = createMarketTransactionHandlers({
      snapshot: getMockSnapshot(),
      t: (key) => key,
      priceSatsPerZsat: 120,
      listingLotsAtomic: [100_000_000_000n],
      currentPriceSatsPerZsat: 120,
      privacy: 'semi',
      listVoucherRequirement: 1n,
      selectedLots: [],
      lotsAtSelectedPrice: [],
      referralCode: 'x',
      referralCheck: { status: 'invalid-format', payoutScriptHex: '' },
      ownListings: [],
      marketLots: [],
      selectedCancelLots: [],
      onListConfirmed: () => {},
      onBuyConfirmed: () => {},
      onCancelConfirmed: () => {},
      onCancelSelectionNarrowed: () => {},
      onError: (message) => { errorMessage = message; },
    });

    handlers.submitBuy();

    expect(errorMessage).toBe('market.referralStatus.invalid-format');
  });
});
