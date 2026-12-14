import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scriptHexToBitcoinAddress } from 'zerosats-validator/consensus/browser';
import type { TransactionSummary } from '../src/api/types';

// E5: every transaction whose network fee the wallet pays hands the rate of its confirmation to the backend, which
// refuses a much higher one before anything is signed. The backend here stops at that point.
const asked = vi.hoisted(() => ({ rates: [] as Array<number | undefined>, signed: 0 }));
const OWNER_PK = '123';

vi.mock('../src/wallet/node-tx-backend', () => ({
  nodeWriteBackend: async () => ({ agreeingNodes: 2, rules: { ruleVersion: 1 }, backend: {
    statusView: async () => ({}),
    feeRate: async (confirmed: number | undefined) => {
      asked.rates.push(confirmed);
      throw Object.assign(new Error('stop'), { code: 'NETWORK_FEE_CHANGED' });
    },
    fundingUtxos: async () => [],
    sign: async () => { asked.signed += 1; return []; },
  } }),
}));
vi.mock('../src/wallet/key-derivation', () => ({
  getActiveDerivedWallet: () => ({ ownerPk: OWNER_PK, spendSecret: '1', seed: '11'.repeat(32), address: 'zsat' }),
}));
vi.mock('../src/wallet/node-wallet', () => ({ getNodeWallet: () => null }));
vi.mock('../src/wallet/second-node-rule', () => ({
  refuseSpendWithoutRecentSecondNode: () => undefined, requireSecondNode: () => undefined,
  secondNodeRequired: () => false, requireSecondAgreeingNode: () => undefined,
}));
const notes = [{ commitment: '1', credits: '5', value: '5', spent: false }];
const cursor = { listings: [{ listingTxid: 'ab'.repeat(32), status: 'open', lots: [] }], notes: [], noteTree: {} };
vi.mock('../src/api/node-wallet-balance', () => ({
  readNodeWalletCursor: async () => cursor, readNodeWalletSpendState: async () => ({ cursor }),
}));
vi.mock('../src/wallet/spendable-wallet-notes', () => ({ readSpendableWalletNotes: async () => ({ cursor, notes }) }));
vi.mock('../src/wallet/node-transaction-shared', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/node-transaction-shared')>(),
  resolveSelectedInputs: async () => [],
}));
vi.mock('../src/wallet/wallet-browser-loader', () => ({ loadWalletBrowser: async () => ({
  selectNotes: () => ({ step: 'SPEND', inputs: [], stepsAfterThis: 0 }), createWalletNoteTree: () => ({}),
  MAX_REFERRER_REGISTRATIONS_PER_BATCH: 8,
}) }));
vi.mock('../src/api/node-data-source', () => ({
  getAgreeingNodesForWallet: async () => ({ nodes: [], writesPaused: false }), isNodeDataSource: true,
}));
vi.mock('../src/wallet/node-market-validation', async (importOriginal) => ({
  ...await importOriginal<object>(), selectOwnedCancelListings: () => [],
}));
vi.mock('../src/referral/load-own-referral-code', () => ({
  loadOwnReferralCode: async () => ({ ownerPk: OWNER_PK, identities: [{ ownerPk: OWNER_PK }] }),
}));

const { runNodeTransaction } = await import('../src/wallet/node-transactions');
const LOT = 'ab'.repeat(32);
const payout = scriptHexToBitcoinAddress(`5120${'11'.repeat(32)}`, 'regtest');

const kinds: Array<[string, Partial<TransactionSummary>]> = [
  ['mint', { kind: 'mint', mintShares: 1 }],
  ['claim', { kind: 'claim', claimRecordIds: ['1'] }],
  ['transfer', { kind: 'transfer', transferRecipient: 'zsat', transferAmountAtomic: 1n, transferPrivacyMode: 'semi' }],
  ['voucher-transfer', { kind: 'voucher-transfer', voucherTransferRecipient: 'zsat', voucherTransferCount: 1n,
    voucherTransferPrivacyMode: 'semi' }],
  ['voucher-buy', { kind: 'voucher-buy', voucherBuyCount: 1 }],
  ['list', { kind: 'list', marketPrivacyMode: 'semi', marketAmountAtomic: 1n, marketParts: 1, marketLotsAtomic: [1n],
    marketPriceSatsPerZsat: 1n }],
  ['buy', { kind: 'buy', marketLotIds: [`${LOT}:0`] }],
  ['cancel', { kind: 'cancel', marketCancelLots: [{ listingTxid: LOT, lotIndex: 0 }] }],
  ['stake', { kind: 'stake', stakePayoutAddress: payout, stakeNodePublicKey: 'cd'.repeat(32) }],
  ['unstake', { kind: 'unstake', unstakeStakeTxid: LOT, unstakeSignature: 'cd'.repeat(64) }],
  ['referrer registration', { kind: 'referrer-registration', referrerPayoutAddress: payout,
    referrerRegistrationOwnerPk: OWNER_PK }],
  ['several referrer registrations', { kind: 'referrer-registration', referrerPayoutAddress: payout,
    referrerRegistrationOwnerPk: OWNER_PK, referrerRegistrationOwnerPks: [OWNER_PK] }],
];

describe('the confirmed fee rate reaches the check before signing', () => {
  beforeEach(() => { asked.rates = []; asked.signed = 0; });

  it.each(kinds)('%s', async (_name, summary) => {
    const states = [];
    for await (const state of runNodeTransaction({
      outputs: [], networkFeeSats: 1n, burnSats: 0n, confirmedFeeRateSatPerVb: 7, ...summary,
    } as TransactionSummary)) states.push(state);
    expect(states.at(-1)).toMatchObject({ status: 'failed', reason: { code: 'NETWORK_FEE_CHANGED',
      messageKey: 'errors.networkFeeChanged' } });
    expect(asked).toEqual({ rates: [7], signed: 0 });
  });
});
