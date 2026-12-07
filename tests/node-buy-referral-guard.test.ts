import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  marketLots: vi.fn(),
  sign: vi.fn(),
  check: vi.fn(),
}));

vi.mock('../src/wallet/key-derivation', () => ({
  getActiveDerivedWallet: () => ({ ownerPk: '3' }),
}));
vi.mock('../src/wallet/node-wallet', () => ({
  getNodeWallet: () => ({ account: { address: 'buyer-address' } }),
}));
vi.mock('../src/wallet/node-tx-backend', async () => (await import('./helpers/node-write-backend')).withWriteBackend({
  nodeTxBackend: async () => ({
    statusView: async () => ({ market: { open: true }, referrers: new Map(), referralBindings: new Map() }),
    feeRate: async () => ({ feeRateSatPerVb: 1 }),
    fundingUtxos: async () => [],
    sign: mocks.sign,
  }),
}));
vi.mock('../src/api/node-wallet-balance', () => ({
  readNodeWalletCursor: async () => ({ listings: [] }),
}));
vi.mock('../src/api/node-market-lots', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/api/node-market-lots')>(),
  getNodeMarketLots: () => mocks.marketLots(),
}));
vi.mock('../src/api/node-data-source', () => ({
  getAgreeingNodesForWallet: async () => ({ nodes: [] }),
}));
vi.mock('../src/market/referral-code', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/market/referral-code')>(),
  checkCurrentMarketReferralCode: mocks.check,
}));

import { runNodeMarketTransaction } from '../src/wallet/node-market-transactions';
import type { TransactionSummary } from '../src/api/types';

const openMarketLot = (listingId: string, lotIndex: number, status = 'open') => ({
  listingId, lotIndex, valueAtomic: '1000000000000', priceSats: '150000', unitPriceSats: 15, status,
  height: 1, txIndex: 0,
});

describe('node BUY referral signing guard', () => {
  beforeEach(() => {
    mocks.marketLots.mockReset().mockResolvedValue([openMarketLot('a'.repeat(64), 0)]);
  });

  it('rejects an eligible but unregistered referrer before calling the signer', async () => {
    mocks.sign.mockReset();
    mocks.check.mockReset().mockResolvedValue({ status: 'referrer-unregistered', payoutScriptHex: '' });
    const summary = {
      kind: 'buy', marketLotIds: [`${'a'.repeat(64)}:0`], marketLotValuesAtomic: ['1000000000000'], marketPriceSatsPerZsat: 15n, marketReferralCode: 'referral-code',
    } as TransactionSummary;
    const transaction = runNodeMarketTransaction(summary);
    await expect(transaction.next()).rejects.toMatchObject({ code: 'BUY_REFERRAL_REFERRER_UNREGISTERED' });
    expect(mocks.sign).toHaveBeenCalledTimes(0);
  });

  it('rejects a different bound referrer before calling the signer', async () => {
    mocks.sign.mockReset();
    mocks.check.mockReset().mockResolvedValue({ status: 'bound-to-other', payoutScriptHex: '' });
    const summary = {
      kind: 'buy', marketLotIds: [`${'a'.repeat(64)}:0`], marketLotValuesAtomic: ['1000000000000'], marketPriceSatsPerZsat: 15n, marketReferralCode: 'referral-code',
    } as TransactionSummary;
    const transaction = runNodeMarketTransaction(summary);
    await expect(transaction.next()).rejects.toMatchObject({ code: 'BUY_REFERRAL_BOUND_TO_OTHER' });
    expect(mocks.sign).toHaveBeenCalledTimes(0);
  });
});
