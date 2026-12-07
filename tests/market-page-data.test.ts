import { describe, expect, it, vi } from 'vitest';
import type { ApiBalance, ApiListing, ApiMarketLot, ApiNetworkStatus, ZsatApi } from '../src/api';
import { readMarketPageApiData } from '../src/market/market-page-api-data';

const lot: ApiMarketLot = {
  listingId: 'public-listing-1',
  lotIndex: 0,
  valueAtomic: '100000000',
  priceSats: '200',
  unitPriceSats: 200,
  status: 'open',
  height: 12,
  txIndex: 0,
};

const listing: ApiListing = {
  id: 'own-listing-1',
  priceSatsPerZsat: 200n,
  amountAtomic: 100000000n,
  lotCount: 1,
  status: 'open',
};

const balance: ApiBalance = {
  availableZsat: 25n,
  pendingZsat: 3n,
  voucherCount: 2n,
};

const networkStatus = { stage: 'market', bitcoinHeight: 12 } as ApiNetworkStatus;

function createApi(overrides: Partial<ZsatApi> = {}): ZsatApi {
  return {
    getMarketLadder: vi.fn(async () => ({ lots: [lot], capped: false })),
    getMyListings: vi.fn(async () => [listing]),
    getBalance: vi.fn(async () => balance),
    getNetworkStatus: vi.fn(async () => networkStatus),
    ...overrides,
  } as unknown as ZsatApi;
}

describe('market page API reads', () => {
  it('does not read own listings without a wallet and keeps public lots', async () => {
    const api = createApi();

    const result = await readMarketPageApiData(api, false, [listing]);

    expect(api.getMyListings).not.toHaveBeenCalled();
    expect(result.openLots).toEqual([lot]);
    expect(result.ownListings).toEqual([]);
    expect(result.ownListingsReadFailed).toBe(false);
  });

  it('keeps public data and previous own listings when the connected wallet read fails', async () => {
    const api = createApi({ getMyListings: vi.fn().mockRejectedValue(new Error('offline')) });

    const result = await readMarketPageApiData(api, true, [listing]);

    expect(result.openLots).toEqual([lot]);
    expect(result.balance).toEqual(balance);
    expect(result.networkStatus).toEqual(networkStatus);
    expect(result.ownListings).toEqual([listing]);
    expect(result.ownListingsReadFailed).toBe(true);
  });

  // Fable review 2026-11-25, C6: a failed ladder read stopped the seller's listings from loading, and with them the
  // cancel button.
  it('still reads the seller\'s own listings when the ladder read fails, and says the ladder failed', async () => {
    const api = createApi({ getMarketLadder: vi.fn().mockRejectedValue(new Error('offline')) });

    const result = await readMarketPageApiData(api, true, []);

    expect(result.openLots).toBeNull();
    expect(result.ownListings).toEqual([listing]);
    expect(result.ownListingsReadFailed).toBe(false);
    expect(result.balance).toEqual(balance);
  });

  it('clears the own listings read failure after a successful refresh', async () => {
    const api = createApi();

    const result = await readMarketPageApiData(api, true, []);

    expect(result.ownListings).toEqual([listing]);
    expect(result.ownListingsReadFailed).toBe(false);
  });

  it('keeps the concrete public lots when network status fails', async () => {
    const api = createApi({ getNetworkStatus: vi.fn().mockRejectedValue(new Error('offline')) });

    const result = await readMarketPageApiData(api, false, []);

    expect(result.openLots).toEqual([lot]);
    expect(result.networkStatus).toBeNull();
  });

  it('keeps the concrete public lots when wallet balance fails', async () => {
    const api = createApi({ getBalance: vi.fn().mockRejectedValue(new Error('offline')) });

    const result = await readMarketPageApiData(api, false, []);

    expect(result.openLots).toEqual([lot]);
    expect(result.balance).toBeNull();
  });

  it('reports a failed public lots read as no lots read (null), never as an empty market', async () => {
    const api = createApi({ getMarketLadder: vi.fn().mockRejectedValue(new Error('offline')) });

    await expect(readMarketPageApiData(api, false, [])).resolves.toMatchObject({ openLots: null });
  });

  it('hands over the public lots before the network status arrives, so the ladder does not wait for it', async () => {
    let answerStatus: (status: ApiNetworkStatus) => void = () => undefined;
    const api = createApi({ getNetworkStatus: vi.fn(() => new Promise<ApiNetworkStatus>((resolve) => {
      answerStatus = resolve;
    })) });
    const shown: ApiMarketLot[][] = [];
    const result = readMarketPageApiData(api, false, [], (lots) => shown.push(lots));
    await vi.waitFor(() => expect(shown).toEqual([[lot]]));
    answerStatus(networkStatus);
    await expect(result).resolves.toMatchObject({ openLots: [lot], networkStatus });
  });

  // Fable seventh review L-1: the page says so when the nodes hold more lots than it reads.
  it('passes on that the nodes hold more lots than were read, and not after a failed read', async () => {
    const capped = createApi({ getMarketLadder: vi.fn(async () => ({ lots: [lot], capped: true })) });
    await expect(readMarketPageApiData(capped, false, [])).resolves.toMatchObject({ openLotsCapped: true });
    await expect(readMarketPageApiData(createApi(), false, [])).resolves.toMatchObject({ openLotsCapped: false });
    const failed = createApi({ getMarketLadder: vi.fn().mockRejectedValue(new Error('offline')) });
    await expect(readMarketPageApiData(failed, true, [])).resolves.toMatchObject({ openLotsCapped: false });
  });
});
