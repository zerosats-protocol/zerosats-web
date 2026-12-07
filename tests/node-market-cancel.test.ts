import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  buildCancel: vi.fn(),
  backend: {
    statusView: vi.fn(),
    feeRate: vi.fn(),
    fundingUtxos: vi.fn(),
    carrierSigningPubKeyHex: vi.fn(),
    sign: vi.fn(),
  },
  readPendingPresigns: vi.fn(),
  marketLots: vi.fn(),
  cursorListings: [{ listingTxid: 'ab'.repeat(32) }],
}));

vi.mock('../src/api/node-market-lots', () => ({ getNodeMarketLots: mocks.marketLots }));

vi.mock('../src/api/node-wallet-balance', () => ({
  readNodeWalletCursor: vi.fn(async () => ({
    listings: mocks.cursorListings,
  })),
}));
vi.mock('../src/wallet/key-derivation', () => ({ getActiveDerivedWallet: () => ({ ownerPk: 'wallet-owner' }) }));
vi.mock('../src/wallet/node-tx-backend', async () => (await import('./helpers/node-write-backend')).withWriteBackend({ nodeTxBackend: async () => mocks.backend }));
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: async () => ({ buildCancel: mocks.buildCancel }),
}));
vi.mock('../src/wallet/node-transaction-shared', () => ({
  codedError: (code: string, message: string) => Object.assign(new Error(message), { code }),
  splitCarrierFunding: () => ({ carrier: { txid: 'cd'.repeat(32), index: 2, amountSats: '10000' } }),
  // Echoes the step the CANCEL was sent with, as the real sendAndFollow puts it into every state it yields.
  sendAndFollow: async function* (_backend: unknown, _psbts: unknown, _after: unknown, operationStep?: unknown) {
    yield { phase: 'sent', ...(operationStep ? { operationStep } : {}) };
  },
}));
vi.mock('../src/wallet/anchor-presigns', () => ({ readPendingPresigns: mocks.readPendingPresigns }));

const { runNodeMarketTransaction } = await import('../src/wallet/node-market-transactions');

async function consume<T>(generator: AsyncGenerator<T>): Promise<T[]> {
  const values: T[] = [];
  for await (const value of generator) values.push(value);
  return values;
}

describe('node CANCEL without presignatures', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cursorListings = [{ listingTxid: 'ab'.repeat(32) }];
    mocks.marketLots.mockResolvedValue([]);
    mocks.backend.statusView.mockResolvedValue({
      market: { open: true, listings: [{ id: 'ab'.repeat(32), lots: [{ status: 'open', lotIndex: 3 }] }] },
    });
    mocks.backend.feeRate.mockResolvedValue({ feeRateSatPerVb: 2 });
    mocks.backend.fundingUtxos.mockResolvedValue([{ txid: 'cd'.repeat(32), index: 2, amountSats: '10000' }]);
    mocks.backend.carrierSigningPubKeyHex.mockResolvedValue('02'.repeat(32));
    mocks.backend.sign.mockResolvedValue(['signed-cancel']);
    mocks.buildCancel.mockReturnValue({ psbts: ['cancel-psbt'], signingPlan: [] });
  });

  it('passes the connected wallet key and selected open lots, without reading presignatures', async () => {
    await consume(runNodeMarketTransaction({
      kind: 'cancel', marketCancelLots: [{ listingTxid: 'ab'.repeat(32), lotIndex: 3 }],
    } as never));

    expect(mocks.buildCancel).toHaveBeenCalledWith(expect.objectContaining({
      selectedLots: [{ listingTxid: 'ab'.repeat(32), lotIndex: 3 }],
      anchorSigningPubKeyHex: '02'.repeat(32),
    }));
    expect(mocks.readPendingPresigns).not.toHaveBeenCalled();
    expect(mocks.backend.sign).toHaveBeenCalledWith(['cancel-psbt'], []);
  });

  it.each([
    'CANCEL_ANCHOR_NOT_OWNED', 'CANCEL_LISTING_NOT_FOUND', 'CANCEL_LOT_NOT_OPEN', 'CANCEL_ANCHOR_DATA_INVALID',
  ])('allows the validator to report %s directly', async (code) => {
    mocks.buildCancel.mockImplementation(() => { throw Object.assign(new Error(code), { code }); });
    await expect(consume(runNodeMarketTransaction({
      kind: 'cancel', marketCancelLots: [{ listingTxid: 'ab'.repeat(32), lotIndex: 3 }],
    } as never))).rejects.toMatchObject({ code });
  });

  it('builds after H with the agreed status view at rule version 2, never paused (W3)', async () => {
    const { RULE_VERSION_1: v1, RULE_VERSION_2: v2, writeOperations, writeRules } = await import(
      './helpers/node-write-backend');
    writeRules.current = { ...v2, quietPeriod: true };
    writeOperations.length = 0;
    try {
      await consume(runNodeMarketTransaction({
        kind: 'cancel', marketCancelLots: [{ listingTxid: 'ab'.repeat(32), lotIndex: 3 }],
      } as never));
      expect(writeOperations).toEqual(['CANCEL']);
      const { statusView } = mocks.buildCancel.mock.calls[0][0] as { statusView: Record<string, unknown> };
      expect([statusView.ruleVersion, statusView.upgrade]).toEqual([2, { status: 'CURRENT', quietPeriod: true }]);
    } finally {
      writeRules.current = v1;
    }
  });

  it('sends only lot 1 when lot 0 is sold', async () => {
    mocks.backend.statusView.mockResolvedValue({ market: { open: true, listings: [{
      id: 'ab'.repeat(32), lots: [
        { status: 'filled', lotIndex: 0 }, { status: 'open', lotIndex: 1 },
      ],
    }] } });
    await consume(runNodeMarketTransaction({
      kind: 'cancel', marketCancelLots: [{ listingTxid: 'ab'.repeat(32), lotIndex: 1 }],
    } as never));
    expect(mocks.buildCancel).toHaveBeenCalledTimes(1);
    expect(mocks.buildCancel.mock.calls[0][0].selectedLots)
      .toEqual([{ listingTxid: 'ab'.repeat(32), lotIndex: 1 }]);
  });

  it('rejects a sold lot before building or signing', async () => {
    mocks.backend.statusView.mockResolvedValue({ market: { open: true, listings: [{
      id: 'ab'.repeat(32), lots: [{ status: 'filled', lotIndex: 0 }, { status: 'open', lotIndex: 1 }],
    }] } });
    await expect(consume(runNodeMarketTransaction({
      kind: 'cancel', marketCancelLots: [{ listingTxid: 'ab'.repeat(32), lotIndex: 0 }],
    } as never))).rejects.toMatchObject({ code: 'CANCEL_LOT_NOT_OPEN' });
    expect(mocks.buildCancel).toHaveBeenCalledTimes(0);
    expect(mocks.backend.sign).toHaveBeenCalledTimes(0);
  });

  it('refuses a trading lot before building or signing', async () => {
    mocks.marketLots.mockResolvedValue([{
      listingId: 'ab'.repeat(32), lotIndex: 3, anchorSpentInMempool: true,
    }]);
    await expect(consume(runNodeMarketTransaction({
      kind: 'cancel', marketCancelLots: [{ listingTxid: 'ab'.repeat(32), lotIndex: 3 }],
    } as never))).rejects.toMatchObject({ code: 'CANCEL_LOT_TRADING' });
    expect(mocks.buildCancel).toHaveBeenCalledTimes(0);
    expect(mocks.backend.sign).toHaveBeenCalledTimes(0);
  });

  it('builds one CANCEL per listing with only that listing’s selected lots', async () => {
    const secondId = 'ef'.repeat(32);
    mocks.cursorListings = [{ listingTxid: 'ab'.repeat(32) }, { listingTxid: secondId }];
    mocks.backend.statusView.mockResolvedValue({ market: { open: true, listings: [
      { id: 'ab'.repeat(32), lots: [{ status: 'open', lotIndex: 0 }, { status: 'open', lotIndex: 1 }] },
      { id: secondId, lots: [{ status: 'open', lotIndex: 0 }, { status: 'open', lotIndex: 1 }] },
    ] } });
    await consume(runNodeMarketTransaction({ kind: 'cancel', marketCancelLots: [
      { listingTxid: 'ab'.repeat(32), lotIndex: 1 }, { listingTxid: secondId, lotIndex: 0 },
    ] } as never));
    expect(mocks.buildCancel).toHaveBeenCalledTimes(2);
    expect(mocks.buildCancel.mock.calls.map(([options]) => options.selectedLots)).toEqual([
      [{ listingTxid: 'ab'.repeat(32), lotIndex: 1 }],
      [{ listingTxid: secondId, lotIndex: 0 }],
    ]);
    expect(mocks.backend.sign).toHaveBeenCalledTimes(2);
  });

  // Regtest 2026-11-28 (refund spec): a two-listing CANCEL showed "Confirmed" after the first listing with no step
  // line, so it read as done while the second CANCEL was still to be sent and confirmed.
  it('numbers the CANCEL of each listing when several are cancelled', async () => {
    const secondId = 'ef'.repeat(32);
    mocks.cursorListings = [{ listingTxid: 'ab'.repeat(32) }, { listingTxid: secondId }];
    mocks.backend.statusView.mockResolvedValue({ market: { open: true, listings: [
      { id: 'ab'.repeat(32), lots: [{ status: 'open', lotIndex: 0 }] },
      { id: secondId, lots: [{ status: 'open', lotIndex: 0 }] },
    ] } });
    const states = await consume(runNodeMarketTransaction({ kind: 'cancel', marketCancelLots: [
      { listingTxid: 'ab'.repeat(32), lotIndex: 0 }, { listingTxid: secondId, lotIndex: 0 },
    ] } as never));
    expect(states).toEqual([
      { phase: 'sent', operationStep: { kind: 'cancel', number: 1, total: 2 } },
      { phase: 'sent', operationStep: { kind: 'cancel', number: 2, total: 2 } },
    ]);
  });

  it('shows no step for the CANCEL of a single listing', async () => {
    const states = await consume(runNodeMarketTransaction({
      kind: 'cancel', marketCancelLots: [{ listingTxid: 'ab'.repeat(32), lotIndex: 3 }],
    } as never));
    expect(states).toEqual([{ phase: 'sent' }]);
  });

  it('rejects a changed lot in the second listing before signing the first', async () => {
    const secondId = 'ef'.repeat(32);
    mocks.cursorListings = [{ listingTxid: 'ab'.repeat(32) }, { listingTxid: secondId }];
    mocks.backend.statusView.mockResolvedValue({ market: { open: true, listings: [
      { id: 'ab'.repeat(32), lots: [{ status: 'open', lotIndex: 0 }] },
      { id: secondId, lots: [{ status: 'filled', lotIndex: 0 }] },
    ] } });
    await expect(consume(runNodeMarketTransaction({ kind: 'cancel', marketCancelLots: [
      { listingTxid: 'ab'.repeat(32), lotIndex: 0 }, { listingTxid: secondId, lotIndex: 0 },
    ] } as never))).rejects.toMatchObject({ code: 'CANCEL_LOT_NOT_OPEN' });
    expect(mocks.buildCancel).toHaveBeenCalledTimes(0);
    expect(mocks.backend.sign).toHaveBeenCalledTimes(0);
  });

  it('cancels a lot a rule upgrade expired: the seller\'s "cancel to get it back" (signet, block 332,462)', async () => {
    // The 16 sats/ZSAT lot listed before v2 activated, as both live nodes reported it at 332,462.
    const listingTxid = 'eee56ff4a1c231d6daf54edd3531936fa7ce678143f38f6abc0b5ffbe4b10cb5';
    mocks.cursorListings = [{ listingTxid }];
    mocks.backend.statusView.mockResolvedValue({ market: { open: true, listings: [{
      id: listingTxid, lots: [{ status: 'upgrade_expired', lotIndex: 0 }],
    }] } });
    mocks.marketLots.mockResolvedValue([{ listingId: listingTxid, lotIndex: 0, unitPriceSats: 16,
      status: 'upgrade_expired', anchorSpentInMempool: false }]);
    const states = await consume(runNodeMarketTransaction({
      kind: 'cancel', marketCancelLots: [{ listingTxid, lotIndex: 0 }],
    } as never));
    expect(mocks.buildCancel).toHaveBeenCalledWith(expect.objectContaining({
      selectedLots: [{ listingTxid, lotIndex: 0 }],
    }));
    expect(mocks.backend.sign).toHaveBeenCalledWith(['cancel-psbt'], []);
    expect(states).toContainEqual({ phase: 'sent' });
  });
});
