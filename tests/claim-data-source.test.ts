import { describe, expect, it } from 'vitest';
import { selectClaimData } from '../src/wallet/claim-availability';
import { wholeZsatToAtomic } from '../src/market/atomic-zsat';
import type { RegtestStatus } from '../src/wallet/regtest-client';

describe('claim data source', () => {
  it('uses the connected regtest pending amount and mint record', () => {
    const regtest: RegtestStatus = {
      connected: true,
      address: null,
      secondAddress: null,
      height: 106,
      mintStartHeight: 104,
      mintEndHeight: 106,
      mintEnded: true,
      pending: 2_000,
      available: 0,
      mint: { txid: 'regtest-mint-1', height: 104, shares: 2, maxShares: 10 },
    };

    expect(selectClaimData(regtest, [{ id: 'mock-claim-1', amountAtomic: wholeZsatToAtomic(1_000n) }]))
      .toEqual({
        records: [{ id: 'regtest-mint-1', amountAtomic: wholeZsatToAtomic(2_000n) }],
        pendingAtomic: wholeZsatToAtomic(2_000n),
      });
  });

  it('keeps the API data source when regtest is not connected', () => {
    const apiRecords = [{ id: 'mock-claim-1', amountAtomic: wholeZsatToAtomic(1_000n) }];

    expect(selectClaimData(null, apiRecords))
      .toEqual({ records: apiRecords, pendingAtomic: wholeZsatToAtomic(1_000n) });
  });
});
