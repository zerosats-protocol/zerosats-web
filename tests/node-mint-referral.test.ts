import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransactionState, TransactionSummary } from '../src/api/types';

const mocks = vi.hoisted(() => ({
  buildMint: vi.fn(), sign: vi.fn(), broadcast: vi.fn(), requireUnchanged: vi.fn(), notesScan: vi.fn(),
  release: vi.fn(), entitlements: [] as Array<{ txid: string; height: number }>,
  input: {} as Record<string, unknown>,
}));
vi.mock('../src/wallet/key-derivation', () => ({
  getActiveDerivedWallet: () => ({ ownerPk: '3', seed: '11'.repeat(32), spendSecret: '5' }) }));
vi.mock('../src/wallet/node-wallet', () => ({ getNodeWallet: () => null }));
vi.mock('../src/wallet/node-tx-backend', async () => (await import('./helpers/node-write-backend')).withWriteBackend({
  nodeTxBackend: async () => ({
    statusView: async () => ({ height: 100, mint: { closeHeight: 10_000, mintedShares: 0, referralMode: 'btc-10pct' } }),
    feeRate: async () => ({ feeRateSatPerVb: 2 }),
    fundingUtxos: async () => [],
    carrierSigningPubKeyHex: async () => 'cc'.repeat(32),
    sign: mocks.sign, broadcast: mocks.broadcast, awaitConfirmation: async () => 120,
  }),
}));
vi.mock('../src/api/node-wallet-balance', () => ({ forgetNodeWalletScan: () => undefined,
  readNodeWalletSpendState: async () => ({ cursor: { listings: [],
  nextMintKeyIndex: 0, entitlements: mocks.entitlements } }) }));
vi.mock('../src/api/node-data-source', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/api/node-data-source')>(),
  getAgreeingNodesForWallet: async () => ({ writesPaused: false,
    nodes: [{ client: { notesScan: mocks.notesScan } }, { client: { notesScan: mocks.notesScan } }] }),
}));
vi.mock('../src/wallet/node-transaction-shared', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/node-transaction-shared')>(),
  splitCarrierFunding: () => ({ carrier: {}, funding: [] }),
}));
vi.mock('../src/wallet/wallet-utxos', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/wallet-utxos')>(), builderUtxo: (utxo: unknown) => utxo }));
vi.mock('../src/wallet/wallet-browser-loader', () => ({ loadWalletBrowser: async () => ({
  buildMint: mocks.buildMint, releaseUnsignedMintKeyIndex: mocks.release, markMintKeyIndexSigning: () => undefined,
  MINT_KEY_SCAN_GAP_LIMIT: 100, finalize: (psbts: string[]) => psbts.map(() => 'ab') }) }));
vi.mock('../src/wallet/mint-confirmed-terms', () => ({ requireConfirmedMintTerms: () => undefined }));
vi.mock('../src/wallet/mint-referral-btc', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/mint-referral-btc')>(),
  mintReferralInput: async () => mocks.input }));

const { runNodeTransaction } = await import('../src/wallet/node-transactions');
const { addMintReferralRecord, changeMintReferralRecord, readMintReferralRecords } =
  await import('../src/wallet/mint-referral-records');
const { mintReferralOutcome } = await import('../src/wallet/mint-referral-btc');
const { ACTIVE_NETWORK } = await import('../src/node/network');

const wallet = { network: ACTIVE_NETWORK, ownerPk: '3' };
const TXID = 'a'.repeat(64);
const coded = (code: string) => Object.assign(new Error(code), { code });
const paidDraft = { referralPaidSats: '10000', referrerPk: '7', referrerPayoutScriptHex: '5120' + '22'.repeat(32),
  ignoredReason: null };
const summary = { kind: 'mint', mintShares: 1, networkFeeSats: 500n, burnSats: 0n, outputs: [],
  mintReferralCode: '', mintReferral: mintReferralOutcome(paidDraft, '7') } as TransactionSummary;
const run = async (value = summary) => {
  const states: TransactionState[] = [];
  for await (const state of runNodeTransaction(value)) states.push(state);
  return states;
};
const minted = (referralPaidSats: string, allocatedAtomic: string, referralIgnoredReason: string | null) => ({
  blocks: [{ height: 120, mints: [{ txid: TXID, allocatedAtomic }],
    wire: { mints: [{ txid: TXID, referralPaidSats, referralIgnoredReason }] } }] });
const FULL = '1000000000000';

beforeEach(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value); } });
  mocks.entitlements = [];
  mocks.sign.mockReset().mockResolvedValue(['commit', 'reveal']);
  mocks.broadcast.mockReset().mockResolvedValue(['b'.repeat(64), TXID]);
  mocks.requireUnchanged.mockReset().mockResolvedValue(undefined);
  mocks.buildMint.mockReset().mockResolvedValue({ psbts: [], signingPlan: [], mintReferral: paidDraft });
  mocks.notesScan.mockReset().mockResolvedValue(minted('10000', FULL, null));
  mocks.release.mockReset();
  mocks.input = { btc: true, requestedReferrerPk: '7', options: { confirmedMintReferral: {} },
    requireUnchanged: mocks.requireUnchanged };
});

// Validator 550bff7b1: a MINT whose referral does not hold where it confirms buys only what the treasury received,
// about 10% less. The page stops what it can before sending, and says what it could not.
describe('a btc-10pct MINT that pays a referrer', () => {
  it('is sent after the facts were read again, and leaves nothing behind once it bought the full amount', async () => {
    const states = await run();
    expect(states.at(-1)).toEqual({ status: 'confirmed', txid: TXID, height: 120 });
    expect(mocks.requireUnchanged).toHaveBeenCalledOnce();
    expect(mocks.requireUnchanged.mock.invocationCallOrder[0]).toBeLessThan(mocks.broadcast.mock.invocationCallOrder[0]);
    expect(mocks.sign.mock.invocationCallOrder[0]).toBeLessThan(mocks.requireUnchanged.mock.invocationCallOrder[0]);
    expect(await readMintReferralRecords(wallet)).toEqual([]);
  });

  it('is not sent when the facts changed while the wallet signed', async () => {
    mocks.requireUnchanged.mockRejectedValue(coded('MINT_REFERRAL_CHANGED_AFTER_SIGNING'));
    expect(await run()).toMatchObject([{ status: 'failed', mintReferralStop: true,
      reason: { messageKey: 'errors.mintReferralChangedSigned' } }]);
    expect(mocks.broadcast).not.toHaveBeenCalled();
    expect(await readMintReferralRecords(wallet)).toEqual([]);
  });

  it('waits for an unconfirmed MINT that pays another referrer, not for one that pays the same', async () => {
    const id = await addMintReferralRecord(wallet, { referrerPk: '9', expectedAtomic: FULL });
    expect(await run()).toMatchObject([{ status: 'failed', mintReferralStop: true,
      reason: { code: 'MINT_REFERRAL_IN_FLIGHT' } }]);
    expect(mocks.sign).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledOnce();
    await changeMintReferralRecord(wallet, id, null);
    await addMintReferralRecord(wallet, { referrerPk: '7', expectedAtomic: FULL });
    expect((await run()).at(-1)).toMatchObject({ status: 'confirmed' });
  });

  it('does not wait for one that confirmed since, after a reload', async () => {
    const other = 'c'.repeat(64);
    const id = await addMintReferralRecord(wallet, { referrerPk: '9', expectedAtomic: FULL });
    await changeMintReferralRecord(wallet, id, { txid: other });
    mocks.entitlements = [{ txid: other, height: 110 }];
    mocks.notesScan.mockImplementation(async (height: number) => height === 110
      ? { blocks: [{ height: 110, mints: [{ txid: other, allocatedAtomic: FULL }],
        wire: { mints: [{ txid: other, referralPaidSats: '10000' }] } }] } : minted('10000', FULL, null));
    expect((await run()).at(-1)).toMatchObject({ status: 'confirmed' });
  });

  it('keeps its record only when it may be on the network', async () => {
    mocks.broadcast.mockRejectedValueOnce(Object.assign(coded('TX_REJECTED'), { status: 400 }));
    expect((await run()).at(-1)).toMatchObject({ status: 'failed' });
    const afterRefusal = await readMintReferralRecords(wallet);
    mocks.broadcast.mockRejectedValueOnce(new Error('connection lost'));
    expect((await run()).at(-1)).toMatchObject({ status: 'failed', sent: 'maybe' });
    expect(await readMintReferralRecords(wallet)).toHaveLength(afterRefusal.length + 1);
    // The node took it but named no valid transaction id.
    mocks.broadcast.mockResolvedValueOnce(['bad']);
    await run();
    expect(await readMintReferralRecords(wallet)).toHaveLength(afterRefusal.length + 2);
    expect(afterRefusal).toEqual([]);
  });

  it('says what it bought when the referral did not hold, and keeps that for the wallet page', async () => {
    mocks.notesScan.mockResolvedValue(minted('0', '900000000000', 'SELF'));
    const shortfall = { allocatedAtomic: '900000000000', expectedAtomic: FULL, reason: 'SELF' };
    expect((await run()).at(-1)).toMatchObject({ status: 'confirmed', mintShortfall: shortfall });
    expect(await readMintReferralRecords(wallet)).toMatchObject([{ txid: TXID, shortfall }]);
    // Its result is known, so it holds back no later MINT.
    mocks.notesScan.mockResolvedValue(minted('10000', FULL, null));
    await addMintReferralRecord({ ...wallet, ownerPk: '4' }, { referrerPk: '9', expectedAtomic: FULL });
    expect((await run()).at(-1)).toMatchObject({ status: 'confirmed' });
  });

  it('is built with no referrer and leaves no record when the user chose none', async () => {
    mocks.input = { btc: true, requestedReferrerPk: null, options: { withoutReferral: true },
      requireUnchanged: mocks.requireUnchanged };
    const unpaid = { referralPaidSats: '0', referrerPk: '0', referrerPayoutScriptHex: null, ignoredReason: null };
    mocks.buildMint.mockResolvedValue({ psbts: [], signingPlan: [], mintReferral: unpaid });
    await addMintReferralRecord(wallet, { referrerPk: '9', expectedAtomic: FULL });
    const states = await run({ ...summary, mintReferral: undefined, mintReferralCode: 'entered-code',
      mintWithoutReferral: true });
    expect(states.at(-1)).toMatchObject({ status: 'confirmed' });
    expect(mocks.buildMint.mock.calls[0][0]).toMatchObject({ withoutReferral: true });
    expect(mocks.buildMint.mock.calls[0][0].referrerAddress ?? null).toBeNull();
    expect(await readMintReferralRecords(wallet)).toHaveLength(1);
  });
});
