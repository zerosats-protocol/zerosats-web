import { beforeEach, describe, expect, it, vi } from 'vitest';

const listRefHeight = vi.fn();

vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: vi.fn(async () => ({ listRefHeight })),
}));

import { validateResponse } from '../src/api/node-response-validation';
import { listingRefHeight } from '../src/wallet/list-ref-height';

describe('LIST reference height', () => {
  beforeEach(() => listRefHeight.mockReset());

  it('uses the wallet-browser listRefHeight result for LIST', async () => {
    const statusView = { market: { currentRefHeight: 71, allowedRefHeights: [72] } };
    listRefHeight.mockReturnValue(72);

    await expect(listingRefHeight(statusView)).resolves.toBe(72);
    expect(listRefHeight).toHaveBeenCalledExactlyOnceWith(statusView);
  });

  it('keeps validated market height fields', () => {
    const statusView = {
      market: {
        predictedListingHeight: 82,
        allowedRefHeights: [82, 84],
        currentRefHeight: 80,
        previousRefHeight: null,
      },
    };

    expect(validateResponse('/status-view', statusView)).toEqual(statusView);
    expect(validateResponse('/status-view', { market: { allowedRefHeights: null } }))
      .toEqual({ market: { allowedRefHeights: null } });
  });

  it.each([Number.NaN, -1])('rejects invalid market reference height %s', (height) => {
    expect(() => validateResponse('/status-view', { market: { currentRefHeight: height } }))
      .toThrow('status view market.currentRefHeight must be null or a nonnegative safe integer');
  });
});
