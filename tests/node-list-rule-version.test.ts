import { afterEach, describe, expect, it, vi } from 'vitest';
import { RULE_VERSION_1, RULE_VERSION_2, writeOperations, writeRules } from './helpers/node-write-backend';

const mocks = vi.hoisted(() => ({ prepareList: vi.fn() }));

vi.mock('../src/wallet/key-derivation', () => ({
  getActiveDerivedWallet: () => ({ ownerPk: '3', seed: '11'.repeat(32) }),
}));
vi.mock('../src/wallet/node-tx-backend', async () => (await import('./helpers/node-write-backend')).withWriteBackend({
  nodeTxBackend: async () => ({
    network: 'regtest',
    statusView: async () => ({ market: { open: true }, proofKeys: {} }),
    feeRate: async () => ({ feeRateSatPerVb: 2 }),
    fundingUtxos: async () => [],
    carrierSigningPubKeyHex: async () => 'cc'.repeat(32),
    sign: async () => ['signed'],
  }),
}));
vi.mock('../src/api/node-data-source', () => ({
  getAgreeingNodesForWallet: async () => ({ nodes: [{ client: { url: 'https://node.test' } }] }),
}));
vi.mock('../src/wallet/spendable-wallet-notes', () => ({
  readSpendableWalletNotes: async () => ({ cursor: { listings: [], notes: [], noteTree: { leaves: [] } }, notes: [] }),
}));
vi.mock('../src/wallet/view-key-indexes', () => ({
  getUsedViewKeyIndexes: async () => [],
  recordUsedViewKeyIndex: async () => undefined,
}));
vi.mock('../src/wallet/node-transaction-shared', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/node-transaction-shared')>(),
  splitCarrierFunding: () => ({ carrier: { txid: 'c'.repeat(64), index: 0, scriptHex: '5120aa', amountSats: '400000',
    address: 'addr', witnessUtxo: { scriptHex: '5120aa', amountSats: '400000' } }, funding: [] }),
  resolveSelectedInputs: async () => [{ note: { commitment: 'list-input' }, spendSecret: 'secret' }],
  sendAndFollow: async function* (...args: unknown[]) {
    (args[5] as () => void)();
    yield { status: 'confirmed', txid: 'ab'.repeat(32), height: 7 };
  },
}));
vi.mock('../src/wallet/proof-sources', () => ({ proofBytes: async () => new Uint8Array() }));
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: async () => ({
    selectNotes: async () => ({ step: 'SPEND', stepsAfterThis: 0, inputs: [] }),
    listRefHeight: () => 330_000,
    prepareList: (...args: unknown[]) => mocks.prepareList(...args),
    createWalletNoteTree: () => ({}),
    createListingChangeInBrowser: async () => ({}),
    createListingProofInBrowser: async () => ({}),
    buildList: async () => ({ psbts: ['psbt'], signingBatch: ['psbt'], signingPlan: [], anchorPresignPsbts: [] }),
  }),
}));

import { runNodeMarketTransaction } from '../src/wallet/node-market-transactions';
import { isNotePendingSpend } from '../src/wallet/pending-note-spends';
import type { TransactionSummary } from '../src/api/types';

// Two lots of 10,000 ZSAT at 15 sats/ZSAT: 150,000 sats each, above the 100,000-sat minimum of rule versions 1 and 2.
const summary = {
  kind: 'list', marketPrivacyMode: 'semi', marketAmountAtomic: 2_000_000_000_000n, marketParts: 2,
  marketLotsAtomic: [1_000_000_000_000n, 1_000_000_000_000n], marketPriceSatsPerZsat: 15n,
} as unknown as TransactionSummary;

async function listUntilTheBuilder() {
  mocks.prepareList.mockReset().mockRejectedValue(new Error('stop at the builder'));
  writeOperations.length = 0;
  await expect(runNodeMarketTransaction(summary).next()).rejects.toThrow('stop at the builder');
  return mocks.prepareList.mock.calls[0][0] as { statusView: Record<string, unknown>; lots: unknown[] };
}

describe('LIST against the agreed rule version (Fable review round 5, W3)', () => {
  afterEach(() => { writeRules.current = RULE_VERSION_1; });

  it('builds under rule version 1 before an upgrade, with no rule state of its own to add', async () => {
    const args = await listUntilTheBuilder();
    expect(writeOperations).toEqual(['LIST']);
    expect(args.statusView.ruleVersion).toBeUndefined();
    expect(args.lots).toHaveLength(2);
  });

  it('hands the builder the agreed status view at rule version 2 after H, which sets the header version', async () => {
    writeRules.current = RULE_VERSION_2;
    const args = await listUntilTheBuilder();
    expect(writeOperations).toEqual(['LIST']);
    expect([args.statusView.ruleVersion, args.statusView.upgrade]).toEqual([2, { status: 'CURRENT',
      quietPeriod: false }]);
  });
});

// E6 case 5: the block of a confirmed LIST can be dropped by a reorg, and its notes then show as unspent.
it('holds the notes of a LIST after its confirmation', async () => {
  mocks.prepareList.mockReset().mockResolvedValue({ burnsAtomic: [], vPubOutAtomic: 0n, hbody: '1' });
  const states = [];
  for await (const state of runNodeMarketTransaction(summary)) {
    states.push(state.status);
    expect(isNotePendingSpend('list-input')).toBe(true);
  }
  expect(states).toEqual(['confirmed']);
  expect(isNotePendingSpend('list-input')).toBe(true);
});
