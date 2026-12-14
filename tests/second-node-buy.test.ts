import { beforeEach, describe, expect, it, vi } from 'vitest';

// Seventeenth Fable review M-1: in a build configured with two nodes, a BUY and a voucher purchase stop when only one
// node agrees, before any lot is read or anything is built; CANCEL is not held back.
const state = vi.hoisted(() => ({
  urls: ['https://node-1.test', 'https://node-2.test'] as string[],
  agreeing: 1,
  rootConfirmed: true,
  lotsRead: 0,
  built: 0,
}));

vi.mock('../src/build-mode', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/build-mode')>(),
  get NODE_URLS() { return state.urls; },
}));
vi.mock('../src/wallet/key-derivation', () => ({
  getActiveDerivedWallet: () => ({ ownerPk: '3', seed: '11'.repeat(32) }),
}));
vi.mock('../src/wallet/node-wallet', () => ({ getNodeWallet: () => null }));
vi.mock('../src/wallet/node-tx-backend', async () => (await import('./helpers/node-write-backend')).withWriteBackend({
  nodeTxBackend: async () => ({
    statusView: async () => ({ market: { open: true } }),
    feeRate: async () => ({ feeRateSatPerVb: 2 }),
    fundingUtxos: async () => [],
    carrierSigningPubKeyHex: async () => 'cc'.repeat(32),
    sign: async () => [],
  }),
}));
vi.mock('../src/api/node-wallet-balance', () => ({
  readNodeWalletCursor: async () => ({ listings: [], notes: [], rootConfirmed: state.rootConfirmed }),
  readNodeWalletSpendState: async () => ({ cursor: { listings: [], notes: [], rootConfirmed: state.rootConfirmed } }),
}));
// Nineteenth review L-3: the count is the one the write backend's own check found (state.agreeing); a separate check
// here always finds two, so a flow that asked it instead would not stop.
vi.mock('../src/api/node-data-source', () => ({
  getAgreeingNodesForWallet: async () => ({ nodes: state.urls.slice(0, 2).map((url) => ({ client: { url } })) }),
}));
vi.mock('../src/wallet/buy-lot-recheck', () => ({
  stillBuyableLots: async () => {
    state.lotsRead += 1;
    throw Object.assign(new Error('stop after the rule'), { code: 'TEST_PAST_RULE' });
  },
}));
vi.mock('../src/wallet/node-transaction-shared', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/node-transaction-shared')>(),
  splitCarrierFunding: () => {
    state.built += 1;
    throw Object.assign(new Error('stop after the rule'), { code: 'TEST_PAST_RULE' });
  },
}));

const { writeAgreeingNodes } = await import('./helpers/node-write-backend');
Object.defineProperty(writeAgreeingNodes, 'current', { get: () => state.agreeing });
const { runNodeMarketTransaction } = await import('../src/wallet/node-market-transactions');
const { nodeVoucherBuy } = await import('../src/wallet/node-voucher-buy');

async function firstError(run: AsyncGenerator<unknown>): Promise<unknown> {
  try {
    for await (const _state of run) { /* the first state is never reached */ }
  } catch (error) {
    return error;
  }
  return null;
}

const buy = () => runNodeMarketTransaction({ kind: 'buy', outputs: [] } as never);
const blocked = { code: 'SINGLE_NODE_SPEND_BLOCKED' };

describe('BUY and voucher purchases need a second node', () => {
  beforeEach(() => {
    state.urls = ['https://node-1.test', 'https://node-2.test'];
    state.agreeing = 1;
    state.rootConfirmed = true;
    state.lotsRead = 0;
    state.built = 0;
  });

  it('stops a BUY with one agreeing node of two configured, before reading the lots', async () => {
    await expect(firstError(buy())).resolves.toMatchObject(blocked);
    expect(state.lotsRead).toBe(0);
    state.agreeing = 2;
    await expect(firstError(buy())).resolves.toMatchObject({ code: 'TEST_PAST_RULE' });
    expect(state.lotsRead).toBe(1);
  });

  it('does not ask a BUY for a confirmed wallet scan: it spends no notes', async () => {
    state.agreeing = 2;
    state.rootConfirmed = false;
    await expect(firstError(buy())).resolves.toMatchObject({ code: 'TEST_PAST_RULE' });
  });

  it('stops a voucher purchase with one agreeing node, or a scan no other node confirmed', async () => {
    await expect(firstError(nodeVoucherBuy(1, 5_000n, undefined))).resolves.toMatchObject(blocked);
    state.agreeing = 2;
    state.rootConfirmed = false;
    await expect(firstError(nodeVoucherBuy(1, 5_000n, undefined))).resolves.toMatchObject(blocked);
    expect(state.built).toBe(0);
    state.rootConfirmed = true;
    await expect(firstError(nodeVoucherBuy(1, 5_000n, undefined))).resolves.toMatchObject({ code: 'TEST_PAST_RULE' });
  });

  it('holds neither back in a build configured with one node', async () => {
    state.urls = ['https://node-1.test'];
    state.rootConfirmed = false;
    await expect(firstError(buy())).resolves.toMatchObject({ code: 'TEST_PAST_RULE' });
    await expect(firstError(nodeVoucherBuy(1, 5_000n, undefined))).resolves.toMatchObject({ code: 'TEST_PAST_RULE' });
  });
});
