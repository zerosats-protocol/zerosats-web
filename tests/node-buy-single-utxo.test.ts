import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RULE_VERSION_1, RULE_VERSION_2, writeOperations, writeRules } from './helpers/node-write-backend';
import { commitChangeOption, revealPaidFromCommitChange } from '../src/wallet/reveal-funding';

const mocks = vi.hoisted(() => ({
  marketLots: vi.fn(),
  attach: vi.fn(),
  proven: { market: { listings: [] as unknown[] }, marker: 'proven-view' },
  buildBuy: vi.fn(),
  split: vi.fn(),
  sign: vi.fn(),
  builtFrom: null as Record<string, unknown> | null,
  nextIndex: 7,
}));

vi.mock('../src/wallet/key-derivation', () => ({
  getActiveDerivedWallet: () => ({ ownerPk: '3', seed: '11'.repeat(32) }),
}));
vi.mock('../src/wallet/node-wallet', () => ({
  getNodeWallet: () => ({ account: { address: 'buyer-address' } }),
}));
vi.mock('../src/wallet/node-tx-backend', async () => (await import('./helpers/node-write-backend')).withWriteBackend({
  nodeTxBackend: async () => ({
    statusView: async () => ({ market: { open: true }, referrers: new Map(), referralBindings: new Map() }),
    feeRate: async () => ({ feeRateSatPerVb: 2 }),
    fundingUtxos: async () => [],
    carrierSigningPubKeyHex: async () => 'cc'.repeat(32),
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
  getAgreeingNodesForWallet: async () => ({ nodes: [{ client: { url: 'https://node.test' } }] }),
}));
vi.mock('../src/market/referral-code', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/market/referral-code')>(),
  checkCurrentMarketReferralCode: async () => ({ status: 'empty', payoutScriptHex: '' }),
}));
vi.mock('../src/wallet/node-transaction-shared', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/node-transaction-shared')>(),
  splitCarrierFunding: (...args: unknown[]) => mocks.split(...args),
}));
// These tests are about the funding fallback: BUY verification has its own tests (verify-buy.test.ts).
vi.mock('../src/wallet/verify-buy', () => ({
  proveBuyInputs: async (input: { builtFrom: Record<string, unknown> }) => {
    mocks.builtFrom = input.builtFrom;
    return { statusView: mocks.proven, proof: null, view: null };
  },
  verifyBuyOutputs: async () => undefined,
  signOnlyAfterVerification: async (verify: () => Promise<void>, sign: () => Promise<unknown>) => {
    await verify();
    return await sign();
  },
}));
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: async () => ({
    attachAnchorPresigs: (...args: unknown[]) => mocks.attach(...args),
    // A fresh index for each build, as the validator issues them.
    createRandomBuyerKeyIndex: () => String(mocks.nextIndex++),
    buildBuy: (...args: unknown[]) => mocks.buildBuy(...args),
  }),
}));

import { runNodeMarketTransaction } from '../src/wallet/node-market-transactions';
import type { TransactionSummary } from '../src/api/types';
import { getValidatorMarketBuyQuote } from '../src/market/market-policy';
import { getNoReferrerPayoutAvailability } from '../src/market/no-referrer-payout';

const openMarketLot = (listingId: string, lotIndex: number, status = 'open') => ({
  listingId, lotIndex, valueAtomic: '1000000000000', priceSats: '150000', unitPriceSats: 15, status,
  height: 1, txIndex: 0,
});

const utxo = (txid: string, amountSats: string) => ({
  txid, index: 0, scriptHex: '5120aa', amountSats, address: 'addr',
  witnessUtxo: { scriptHex: '5120aa', amountSats },
});
const noReferrerScript = () => {
  const payout = getNoReferrerPayoutAvailability();
  return payout.available ? payout.scriptHex : '';
};
// What the buyer confirmed: one lot of 10,000 ZSAT at 15 sats/ZSAT, and the payments the validator quote makes of it.
const summary = {
  kind: 'buy', marketLotIds: [`${'a'.repeat(64)}:0`], marketLotValuesAtomic: ['1000000000000'],
  marketPriceSatsPerZsat: 15n, marketReferralCode: '', marketAmountAtomic: 1000000000000n, marketGrossSats: 150000n,
  outputs: getValidatorMarketBuyQuote({ lotGrossSats: [150000n], hasReferrer: false }).outputs.map((output) => ({
    destination: output.role === 'no_referrer' ? noReferrerScript() : output.role, destinationKind: 'label',
    amount: output.sats, purpose: output.role,
  })),
} as TransactionSummary;
// The proven rows the BUY is built from, with the confirmed terms (C1: buy-confirmed-terms.ts compares them).
const provenListing = (listingTxid: string, lotIndex: number, terms: Record<string, unknown> = {
  valueAtomic: '1000000000000', unitPriceSats: 15 }) => ({ id: listingTxid,
  lots: [{ lotIndex, status: 'open', listedHeight: 1, ...terms }] });

describe('reveal funding choice', () => {
  it('pays the reveal from the commit change only when no separate output is left', () => {
    expect(revealPaidFromCommitChange([])).toBe(true);
    expect(revealPaidFromCommitChange([utxo('b'.repeat(64), '1000')])).toBe(false);
    expect(commitChangeOption([])).toEqual({ revealFromCommitChange: true });
    expect(commitChangeOption([utxo('b'.repeat(64), '1000')])).toEqual({});
  });
});

describe('node BUY with one wallet output', () => {
  beforeEach(() => {
    mocks.buildBuy.mockReset().mockRejectedValue(new Error('stop after the builder call'));
    mocks.split.mockReset();
    mocks.attach.mockReset().mockResolvedValue([0]);
    mocks.marketLots.mockReset().mockResolvedValue([openMarketLot('a'.repeat(64), 0)]);
    mocks.proven.market.listings = [provenListing('a'.repeat(64), 0), provenListing('b'.repeat(64), 2)];
  });

  it('signs nothing when the draft does not pay the protocol share the confirmation showed (N6)', async () => {
    mocks.split.mockReturnValue({ carrier: utxo('c'.repeat(64), '400000'), funding: [] });
    const shown = { ...summary, outputs: summary.outputs.map((output) => (output.destination === noReferrerScript()
      ? { ...output, destinationKind: 'script' as const } : output)) };
    mocks.buildBuy.mockReset().mockResolvedValue({ psbts: ['p'], signingPlan: [],
      outputCheck: [{ sats: 1, scriptHex: noReferrerScript() }] });
    mocks.sign.mockReset();
    await expect(runNodeMarketTransaction(shown).next()).rejects.toMatchObject({ code: 'BUY_TERMS_CHANGED' });
    expect(mocks.sign).toHaveBeenCalledTimes(0);
  });

  it('builds nothing when the proven lot has other terms than the buyer confirmed (C1)', async () => {
    // The market read showed the confirmed terms; the proof shows the real lot: 100 ZSAT at 1,500 sats/ZSAT.
    mocks.proven.market.listings = [provenListing('a'.repeat(64), 0, { valueAtomic: '10000000000',
      unitPriceSats: 1_500 })];
    mocks.split.mockReturnValue({ carrier: utxo('c'.repeat(64), '400000'), funding: [] });
    await expect(runNodeMarketTransaction(summary).next()).rejects.toMatchObject({ code: 'BUY_TERMS_CHANGED' });
    expect(mocks.buildBuy).toHaveBeenCalledTimes(0);
    expect(mocks.sign).toHaveBeenCalledTimes(0);
  });

  it('swaps a lot taken since it was selected for an open lot of the same size and price before building', async () => {
    mocks.split.mockReturnValue({ carrier: utxo('c'.repeat(64), '400000'), funding: [] });
    mocks.marketLots.mockResolvedValue([openMarketLot('a'.repeat(64), 0, 'filled'), openMarketLot('b'.repeat(64), 2)]);
    mocks.attach.mockImplementation(async ({ listingTxid }: { listingTxid: string }) => (
      listingTxid === 'b'.repeat(64) ? [2] : []));
    writeOperations.length = 0;
    await expect(runNodeMarketTransaction(summary).next()).rejects.toThrow('stop after the builder call');
    const args = mocks.buildBuy.mock.calls[0][0] as { selectedLots: unknown };
    expect(args.selectedLots).toEqual([{ listingTxid: 'b'.repeat(64), lotIndex: 2 }]);
    // The BUY is built for the agreeing nodes' rule version, and not at all in a quiet period (payload-rule-version).
    expect(writeOperations).toEqual(['BUY']);
  });

  it('proves the BUY from the agreed status view at rule version 2 after H (W3)', async () => {
    mocks.split.mockReturnValue({ carrier: utxo('c'.repeat(64), '400000'), funding: [] });
    writeRules.current = RULE_VERSION_2;
    try {
      await expect(runNodeMarketTransaction(summary).next()).rejects.toThrow('stop after the builder call');
      // proveBuyInputs keeps this view's other fields in the proven view the builder reads (verify-buy.test.ts).
      expect([mocks.builtFrom?.ruleVersion, mocks.builtFrom?.upgrade]).toEqual([2, { status: 'CURRENT',
        quietPeriod: false }]);
    } finally {
      writeRules.current = RULE_VERSION_1;
    }
  });

  it('builds nothing when a selected lot was taken and no lot of the same size and price is open', async () => {
    mocks.marketLots.mockResolvedValue([openMarketLot('a'.repeat(64), 0, 'filled')]);
    await expect(runNodeMarketTransaction(summary).next()).rejects.toMatchObject({ code: 'BUY_LOT_TAKEN' });
    expect(mocks.buildBuy).toHaveBeenCalledTimes(0);
  });

  it('attaches the presignatures to the proven rows, and the builder reads that same proven view', async () => {
    mocks.split.mockReturnValue({ carrier: utxo('c'.repeat(64), '400000'), funding: [] });
    await expect(runNodeMarketTransaction(summary).next()).rejects.toThrow('stop after the builder call');
    const attachArgs = mocks.attach.mock.calls[0][0] as { statusView: unknown };
    expect(attachArgs.statusView).toBe(mocks.proven);
    const buildArgs = mocks.buildBuy.mock.calls[0][0] as { statusView: unknown };
    expect(buildArgs.statusView).toBe(mocks.proven);
  });

  it('asks the builder for a reveal paid from the commit change and sends no buyer outputs', async () => {
    mocks.split.mockReturnValue({ carrier: utxo('c'.repeat(64), '400000'), funding: [] });
    await expect(runNodeMarketTransaction(summary).next()).rejects.toThrow('stop after the builder call');
    const args = mocks.buildBuy.mock.calls[0][0] as Record<string, unknown>;
    expect(args.buyerUtxos).toEqual([]);
    expect(args.revealFromCommitChange).toBe(true);
    expect(args.carrierFundingUtxo).toEqual({
      txid: 'c'.repeat(64), index: 0, scriptHex: '5120aa', amountSats: '400000',
      witnessUtxo: { scriptHex: '5120aa', amountSats: '400000' },
    });
  });

  it('keeps the separate buyer output when the wallet has more than one', async () => {
    mocks.split.mockReturnValue({
      carrier: utxo('c'.repeat(64), '400000'), funding: [utxo('d'.repeat(64), '900000')],
    });
    await expect(runNodeMarketTransaction(summary).next()).rejects.toThrow('stop after the builder call');
    const args = mocks.buildBuy.mock.calls[0][0] as Record<string, unknown>;
    expect(args.buyerUtxos).toEqual([{
      txid: 'd'.repeat(64), index: 0, scriptHex: '5120aa', amountSats: '900000',
      witnessUtxo: { scriptHex: '5120aa', amountSats: '900000' },
    }]);
    expect(args.revealFromCommitChange).toBeUndefined();
  });

  it('retries from the carrier alone when the other output is too small (0.08 BTC carrier, 8000-sat dust)', async () => {
    mocks.split.mockReturnValue({
      carrier: utxo('c'.repeat(64), '8000000'), funding: [utxo('d'.repeat(64), '8000')],
    });
    const insufficient = Object.assign(new Error('short'), { code: 'INSUFFICIENT_FUNDS', shortfallSats: 105210 });
    mocks.buildBuy.mockReset()
      .mockRejectedValueOnce(insufficient)
      .mockResolvedValueOnce({ psbts: ['p'], signingPlan: [] });
    mocks.sign.mockReset().mockRejectedValue(new Error('stop after signing'));
    await expect(runNodeMarketTransaction(summary).next()).rejects.toThrow('stop after signing');
    expect(mocks.buildBuy).toHaveBeenCalledTimes(2);
    const first = mocks.buildBuy.mock.calls[0][0] as Record<string, unknown>;
    const second = mocks.buildBuy.mock.calls[1][0] as Record<string, unknown>;
    expect((first.buyerUtxos as unknown[]).length).toBe(1);
    expect(second.buyerUtxos).toEqual([]);
    expect(second.revealFromCommitChange).toBe(true);
    expect((second.carrierFundingUtxo as { amountSats: string }).amountSats).toBe('8000000');
    // M13 (12-01): the validator consumes a build's buyerKeyIndex before it reports the funding short, so the retry
    // must come with a fresh one, and its own buyerPk.
    expect(second.buyerKeyIndex).not.toBe(first.buyerKeyIndex);
    expect(second.buyerPk).not.toBe(first.buyerPk);
  });

  it('reports the carrier path\'s shortfall when it is short as well', async () => {
    mocks.split.mockReturnValue({
      carrier: utxo('c'.repeat(64), '60000'), funding: [utxo('d'.repeat(64), '8000')],
    });
    const first = Object.assign(new Error('short'), { code: 'INSUFFICIENT_FUNDS', shortfallSats: 105210 });
    const second = Object.assign(new Error('short'), { code: 'INSUFFICIENT_FUNDS', shortfallSats: 113210 });
    mocks.buildBuy.mockReset().mockRejectedValueOnce(first).mockRejectedValueOnce(second);
    await expect(runNodeMarketTransaction(summary).next()).rejects.toMatchObject({ shortfallSats: 113210 });
    expect(mocks.buildBuy).toHaveBeenCalledTimes(2);
  });

  it('does not retry on other errors', async () => {
    mocks.split.mockReturnValue({
      carrier: utxo('c'.repeat(64), '400000'), funding: [utxo('d'.repeat(64), '900000')],
    });
    mocks.buildBuy.mockReset().mockRejectedValue(Object.assign(new Error('x'), { code: 'BUYER_KEY_MISMATCH' }));
    await expect(runNodeMarketTransaction(summary).next()).rejects.toMatchObject({ code: 'BUYER_KEY_MISMATCH' });
    expect(mocks.buildBuy).toHaveBeenCalledTimes(1);
  });
});
