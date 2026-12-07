import { describe, expect, it } from 'vitest';
import { requireConfirmedListingBurn } from '../src/wallet/listing-burn-check';

describe('LIST burn matches the confirmed burn', () => {
  it('accepts per-lot burns that add up to the confirmed burn', () => {
    expect(() => requireConfirmedListingBurn(['71428571428', '71428571428'], 142857142856n)).not.toThrow();
    expect(() => requireConfirmedListingBurn(['0', '0'], 0n)).not.toThrow();
  });

  it('refuses to sign when the builder burn differs from the confirmed burn', () => {
    expect(() => requireConfirmedListingBurn(['71428571428'], 0n))
      .toThrow(expect.objectContaining({ code: 'PRICE_CHANGED' }));
    expect(() => requireConfirmedListingBurn(['0'], 66666666666n))
      .toThrow(expect.objectContaining({ code: 'PRICE_CHANGED' }));
  });

  it('refuses missing, negative or malformed burn amounts', () => {
    expect(() => requireConfirmedListingBurn(undefined, 0n)).toThrow(expect.objectContaining({ code: 'PRICE_CHANGED' }));
    expect(() => requireConfirmedListingBurn(['-1'], -1n)).toThrow(expect.objectContaining({ code: 'PRICE_CHANGED' }));
    expect(() => requireConfirmedListingBurn([{}], 0n)).toThrow(expect.objectContaining({ code: 'PRICE_CHANGED' }));
  });
});
