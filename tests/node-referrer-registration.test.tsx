import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { VNode } from 'preact';
import { scriptHexToBitcoinAddress } from 'zerosats-validator/consensus/browser';
import { REFERRER_REGISTRATION_GRACE_BLOCKS } from 'zerosats-validator/consensus/params';
import {
  WalletReferrerPayoutContent, batchRegistrationOwnerPks, otherIdentitiesToRegister, payoutChangeRemainingBlocks,
} from '../src/components/WalletReferrerPayout';
import type { OwnReferralSelection } from '../src/referral/load-own-referral-code';
import {
  getPendingReferrerRegistration, clearPendingReferrerRegistration,
} from '../src/wallet/pending-referrer-registration';

const mocks = vi.hoisted(() => ({
  backend: {
    statusView: vi.fn(), feeRate: vi.fn(), fundingUtxos: vi.fn(), carrierSigningPubKeyHex: vi.fn(), sign: vi.fn(),
  },
  loadOwnReferralCode: vi.fn(),
  getAgreeingNodesForWallet: vi.fn(),
  readNodeWalletCursor: vi.fn(),
  getActiveDerivedWallet: vi.fn(),
  confirmReferrerPayoutSeq: vi.fn(),
  splitCarrierFunding: vi.fn(),
  sendAndFollow: vi.fn(),
  proveClaimOwners: vi.fn(),
  loadDeriveMintOneTimeKeyFromSeed: vi.fn(),
  loadDeriveBuyerOneTimeKeyFromSeed: vi.fn(),
  prepareClaim: vi.fn(),
  buildReferrerRegistration: vi.fn(),
  prepareReferrerRegistrations: vi.fn(),
  buildReferrerRegistrations: vi.fn(),
}));

vi.mock('../src/referral/load-own-referral-code', () => ({ loadOwnReferralCode: mocks.loadOwnReferralCode }));
vi.mock('../src/api/node-data-source', () => ({ getAgreeingNodesForWallet: mocks.getAgreeingNodesForWallet }));
vi.mock('../src/api/node-wallet-balance', () => ({ readNodeWalletCursor: mocks.readNodeWalletCursor }));
vi.mock('../src/wallet/key-derivation', () => ({ getActiveDerivedWallet: mocks.getActiveDerivedWallet }));
vi.mock('../src/wallet/referrer-payout-seq', () => ({ confirmReferrerPayoutSeq: mocks.confirmReferrerPayoutSeq }));
vi.mock('../src/wallet/node-tx-backend', async () => (await import('./helpers/node-write-backend')).withWriteBackend({ nodeTxBackend: async () => mocks.backend }));
vi.mock('../src/wallet/node-transaction-shared', () => ({
  codedError: (code: string, message: string) => Object.assign(new Error(message), { code }),
  splitCarrierFunding: mocks.splitCarrierFunding,
  sendAndFollow: mocks.sendAndFollow,
}));
vi.mock('../src/wallet/claim-owner-proofs', () => ({ proveClaimOwners: mocks.proveClaimOwners }));
vi.mock('../src/wallet/settlement-browser-loader', () => ({
  loadDeriveMintOneTimeKeyFromSeed: mocks.loadDeriveMintOneTimeKeyFromSeed,
  loadDeriveBuyerOneTimeKeyFromSeed: mocks.loadDeriveBuyerOneTimeKeyFromSeed,
}));
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: async () => ({
    prepareClaim: mocks.prepareClaim,
    buildReferrerRegistration: mocks.buildReferrerRegistration,
    prepareReferrerRegistrations: mocks.prepareReferrerRegistrations,
    buildReferrerRegistrations: mocks.buildReferrerRegistrations,
    MAX_REFERRER_REGISTRATIONS_PER_BATCH: 8,
  }),
}));

import {
  assertRegisteredPayout, nodeReferrerRegistration, nodeReferrerRegistrations, referralPayoutScriptHex,
  waitForRegisteredPayout,
} from '../src/wallet/node-referrer-registration';

const ownerPk = '123';
const payoutScriptHex = `5120${'11'.repeat(32)}`;
const payoutAddress = scriptHexToBitcoinAddress(payoutScriptHex, 'regtest');

function selection(payout: string | null, height: number): NonNullable<OwnReferralSelection> {
  return {
    code: 'rzref1example', ownerPk, keyIndex: 2, payoutScriptHex: payout,
    identities: [{ code: 'rzref1example', ownerPk, keyIndex: 2, payoutScriptHex: payout }],
    payoutAddress: payout ? scriptHexToBitcoinAddress(payout, 'regtest') : null,
    registrationHeight: payout ? height : null, changedAtHeight: null, statusHeight: height,
  };
}

function nodes(node: VNode | VNode[] | null | undefined): VNode[] {
  if (!node) return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (typeof node !== 'object' || !('props' in node)) return [];
  return [node, ...nodes(node.props.children as VNode | VNode[])];
}

async function collect<T>(iterator: AsyncIterable<T>): Promise<T[]> {
  const values: T[] = [];
  for await (const value of iterator) values.push(value);
  return values;
}

const translate = (key: string, values?: Record<string, unknown>) =>
  key === 'wallet.referrerPayoutBlocksRemaining' ? `Remaining ${values?.blocks} blocks` : key;

describe('referrer payout panel', () => {
  it('shows the broadcast txid and disables registration while confirmation is pending', () => {
    const pending = { ownerPk, scriptHex: payoutScriptHex, txid: 'bb'.repeat(32) };
    const tree = WalletReferrerPayoutContent({ selection: selection(null, 200), address: payoutAddress,
      error: '', busy: false, pending, t: translate, onAddress: () => undefined, onReview: () => undefined });
    const found = nodes(tree);
    expect(found.find((node) => node.type === 'p')?.props.children).toBe('wallet.referrerRegistrationPending');
    expect((found.find((node) => node.type === 'button' &&
      node.props.children === 'wallet.registerReferrerPayout')?.props as { disabled?: boolean }).disabled).toBe(true);
    expect(found.some((node) => (node.props as { value?: string }).value === pending.txid)).toBe(true);
  });
  it('shows registration for an eligible owner without a payout', () => {
    const tree = WalletReferrerPayoutContent({ selection: selection(null, 200), address: payoutAddress,
      error: '', busy: false, t: translate, onAddress: () => undefined, onReview: () => undefined });
    const buttons = nodes(tree).filter((node) => node.type === 'button');
    expect(buttons[0].props.children).toBe('wallet.registerReferrerPayout');
    expect((buttons[0].props as { disabled?: boolean }).disabled).toBe(false);
  });

  it('shows the registered address and disables a change until the validator grace period ends', () => {
    const registered = selection(payoutScriptHex, 200);
    registered.statusHeight = 200;
    expect(payoutChangeRemainingBlocks(registered)).toBe(REFERRER_REGISTRATION_GRACE_BLOCKS - 1);
    const tree = WalletReferrerPayoutContent({ selection: registered, address: payoutAddress,
      error: '', busy: false, t: translate, onAddress: () => undefined, onReview: () => undefined });
    const found = nodes(tree);
    expect((found.find((node) => node.type === 'code')?.props as { title?: string }).title).toBe(payoutAddress);
    const change = found.find((node) => node.type === 'button');
    expect(change?.props.children).toBe('wallet.changeReferrerPayout');
    expect((change?.props as { disabled?: boolean }).disabled).toBe(true);
    expect(found.find((node) => node.type === 'p')?.props.children).toBe(`Remaining ${REFERRER_REGISTRATION_GRACE_BLOCKS - 1} blocks`);
    registered.statusHeight = 200 + REFERRER_REGISTRATION_GRACE_BLOCKS - 1;
    expect(payoutChangeRemainingBlocks(registered)).toBe(0);
  });

  it('rejects a non Taproot and a different network address', () => {
    const segwitAddress = scriptHexToBitcoinAddress(`0014${'22'.repeat(20)}`, 'regtest');
    expect(() => referralPayoutScriptHex(segwitAddress)).toThrowError(
      expect.objectContaining({ code: 'REFERRER_PAYOUT_NOT_TAPROOT' }));
    const signetAddress = scriptHexToBitcoinAddress(payoutScriptHex, 'signet');
    expect(() => referralPayoutScriptHex(signetAddress)).toThrowError(
      expect.objectContaining({ code: 'REFERRER_PAYOUT_NOT_TAPROOT' }));
  });
});

describe('batch registration of referral identities', () => {
  const identity = (pk: string, payout: string | null, keyIndex: number) => (
    { code: `rzref1-${pk}`, ownerPk: pk, keyIndex, payoutScriptHex: payout });

  it('offers the main identity and the other unregistered ones, up to the batch limit', () => {
    const main = selection(null, 200);
    main.identities = [identity(ownerPk, null, 2), identity('a', null, 3), identity('b', payoutScriptHex, 4),
      identity('c', null, 5), identity('d', null, 6)];
    expect(batchRegistrationOwnerPks(main, 8)).toEqual([ownerPk, 'a', 'c', 'd']);
    expect(batchRegistrationOwnerPks(main, 2)).toEqual([ownerPk, 'a']);
    expect(batchRegistrationOwnerPks(main, 1)).toEqual([ownerPk]);
    // The limit is not known yet: the main identity only.
    expect(batchRegistrationOwnerPks(main, null)).toEqual([ownerPk]);
  });

  it('batches only a first registration, never a payout change', () => {
    const registered = selection(payoutScriptHex, 200);
    registered.identities = [identity(ownerPk, payoutScriptHex, 2), identity('a', null, 3)];
    expect(batchRegistrationOwnerPks(registered, 8)).toEqual([ownerPk]);
  });

  it('offers the unregistered identities to a main identity that already has an address, never the registered ones', () => {
    // A's case: the main identity is registered (and still in its cooldown), four others are not, one other is.
    const registered = selection(payoutScriptHex, 200);
    registered.identities = [identity(ownerPk, payoutScriptHex, 2), identity('a', null, 3),
      identity('b', null, 4), identity('r', payoutScriptHex, 5), identity('c', null, 6), identity('d', null, 7)];
    expect(otherIdentitiesToRegister(registered, 8)).toEqual(['a', 'b', 'c', 'd']);
    expect(otherIdentitiesToRegister(registered, 3)).toEqual(['a', 'b', 'c']);
    expect(otherIdentitiesToRegister(registered, null)).toEqual([]);
    // Nothing to offer when everything has an address, or when the main identity is the one still unregistered.
    registered.identities = [identity(ownerPk, payoutScriptHex, 2), identity('r', payoutScriptHex, 5)];
    expect(otherIdentitiesToRegister(registered, 8)).toEqual([]);
    expect(otherIdentitiesToRegister(selection(null, 200), 8)).toEqual([]);
  });

  it('shows the register-the-others block and keeps its button usable during the main identity\'s cooldown', () => {
    const registered = selection(payoutScriptHex, 200);
    registered.statusHeight = 200;
    expect(payoutChangeRemainingBlocks(registered)).toBeGreaterThan(0);
    const found = nodes(WalletReferrerPayoutContent({
      selection: registered, address: payoutAddress, error: '', busy: false, t: translate,
      onAddress: () => undefined, onReview: () => undefined, otherCount: 4, otherFeeSats: 4_000n,
      onRegisterOthers: () => undefined,
    }));
    const others = found.find((node) => node.type === 'button' && node.props.children === 'wallet.registerOtherIdentities');
    expect((others?.props as { disabled?: boolean }).disabled).toBe(false);
    expect(found.map((node) => node.props.children)).toContain('wallet.otherIdentitiesUnregistered');
    const pending = { ownerPk: 'a', scriptHex: payoutScriptHex, txid: 'dd'.repeat(32) };
    const waiting = nodes(WalletReferrerPayoutContent({
      selection: registered, address: payoutAddress, error: '', busy: false, t: translate,
      onAddress: () => undefined, onReview: () => undefined, otherCount: 4, otherPending: pending,
      onRegisterOthers: () => undefined,
    }));
    const disabledOthers = waiting.find((node) => node.type === 'button'
      && node.props.children === 'wallet.registerOtherIdentities');
    expect((disabledOthers?.props as { disabled?: boolean }).disabled).toBe(true);
  });

  it('shows the all-identities box with the fee and the public link note only when there are several', () => {
    const view = (batchCount: number, extraFeeSats: bigint | null) => nodes(WalletReferrerPayoutContent({
      selection: selection(null, 200), address: payoutAddress, error: '', busy: false, t: translate,
      onAddress: () => undefined, onReview: () => undefined, batchCount, registerAll: false, extraFeeSats,
    }));
    expect(view(1, null).some((node) => node.type === 'input' && (node.props as { type?: string }).type === 'checkbox')).toBe(false);
    const several = view(3, 1_234n);
    expect(several.some((node) => node.type === 'input' && (node.props as { type?: string }).type === 'checkbox')).toBe(true);
    expect(several.map((node) => node.props.children)).toContain('wallet.registerAllReferralIdentitiesNote');
    expect(several.map((node) => node.props.children)).toContain('wallet.registerAllReferralIdentitiesFee');
    expect(view(3, null).map((node) => node.props.children)).not.toContain('wallet.registerAllReferralIdentitiesFee');
  });
});

describe('nodes referrer registration', () => {
  let statusView: Record<string, unknown>;

  beforeEach(() => {
    vi.clearAllMocks();
    clearPendingReferrerRegistration(ownerPk);
    statusView = { height: 200, referrers: new Map([[ownerPk, { eligible: true }]]) };
    mocks.backend.statusView.mockImplementation(async () => statusView);
    mocks.backend.feeRate.mockResolvedValue({ feeRateSatPerVb: 3 });
    mocks.backend.fundingUtxos.mockResolvedValue([{ txid: 'aa'.repeat(32), index: 0, address: payoutAddress }]);
    mocks.backend.carrierSigningPubKeyHex.mockResolvedValue('carrier-pk');
    mocks.backend.sign.mockResolvedValue(['signed-psbt']);
    mocks.getAgreeingNodesForWallet.mockResolvedValue({
      writesPaused: false, nodes: [{ url: 'https://node.example', height: 200 }],
    });
    mocks.readNodeWalletCursor.mockResolvedValue({ listings: [] });
    mocks.getActiveDerivedWallet.mockReturnValue({ seed: 'fixture-seed' });
    mocks.loadOwnReferralCode.mockResolvedValue(selection(null, 200));
    mocks.confirmReferrerPayoutSeq.mockResolvedValue({ payoutSeq: '7', agreedNodes: 1 });
    mocks.splitCarrierFunding.mockReturnValue({ carrier: { txid: 'aa'.repeat(32), index: 0,
      address: payoutAddress, amountSats: '100000' } });
    mocks.loadDeriveMintOneTimeKeyFromSeed.mockResolvedValue(async () => ({
      buyerPk: ownerPk, buyerSpendSecret: 'fixture-spend-secret',
    }));
    mocks.loadDeriveBuyerOneTimeKeyFromSeed.mockResolvedValue(async () => ({
      buyerPk: ownerPk, buyerSpendSecret: 'fixture-buy-spend-secret',
    }));
    mocks.prepareClaim.mockResolvedValue({ claimPayloadHash: 'fixture-hash' });
    mocks.proveClaimOwners.mockResolvedValue([{ ownerId: ownerPk, proof: 'fixture-proof' }]);
    mocks.buildReferrerRegistration.mockResolvedValue({ psbts: ['psbt'], signingPlan: [] });
    mocks.sendAndFollow.mockImplementation(async function *() {
      statusView = { height: 201, referrers: new Map([[ownerPk,
        { eligible: true, payoutScriptHex }]]) };
      yield { status: 'confirmed', txid: 'bb'.repeat(32), height: 201 };
    });
  });

  it('builds a zero-record CLAIM for the selected owner with the confirmed payout sequence', async () => {
    const states = await collect(nodeReferrerRegistration(payoutAddress, ownerPk, undefined));
    expect(states).toEqual([{ status: 'confirmed', txid: 'bb'.repeat(32), height: 201 }]);
    expect(mocks.buildReferrerRegistration).toHaveBeenCalledWith(expect.objectContaining({
      registrationOwnerId: ownerPk,
      referrerPayoutScriptHex: payoutScriptHex,
      confirmedPayoutSeq: '7',
      recordIds: [],
      feeRateSatVb: 3,
      carrierSigningPubKeyHex: 'carrier-pk',
      proofResults: [{ ownerId: ownerPk, proof: 'fixture-proof' }],
    }));
    expect(mocks.confirmReferrerPayoutSeq).toHaveBeenCalledWith([
      { stakeId: 'https://node.example', apiUrl: 'https://node.example', lastDigestHeight: 200 },
    ], ownerPk);
  });

  it('proves a BUY-only referral identity with its BUY spend key', async () => {
    const own = { ...selection(null, 200), keyIndex: '6325168098907922289', keySource: 'buy' as const };
    own.identities = [{ code: own.code, ownerPk, keyIndex: own.keyIndex, keySource: 'buy', payoutScriptHex: null }];
    mocks.loadOwnReferralCode.mockResolvedValue(own);
    expect(await collect(nodeReferrerRegistration(payoutAddress, ownerPk, undefined)))
      .toEqual([{ status: 'confirmed', txid: 'bb'.repeat(32), height: 201 }]);
    expect(mocks.proveClaimOwners).toHaveBeenCalledWith(
      [{ ownerId: ownerPk, spendSecret: 'fixture-buy-spend-secret' }], 'fixture-hash', undefined);
    expect(mocks.loadDeriveMintOneTimeKeyFromSeed).not.toHaveBeenCalled();
  });

  it('keeps the broadcast registration in memory until the status view confirms its script', async () => {
    mocks.sendAndFollow.mockImplementation(async function *() {
      yield { status: 'mempool', txid: 'bb'.repeat(32) };
      statusView = { height: 201, referrers: new Map([[ownerPk,
        { eligible: true, payoutScriptHex }]]) };
      yield { status: 'confirmed', txid: 'bb'.repeat(32), height: 201 };
    });
    const transaction = nodeReferrerRegistration(payoutAddress, ownerPk, undefined);
    expect((await transaction.next()).value).toEqual({ status: 'mempool', txid: 'bb'.repeat(32) });
    expect(getPendingReferrerRegistration(ownerPk)).toEqual({
      ownerPk, scriptHex: payoutScriptHex, txid: 'bb'.repeat(32),
    });
    expect((await transaction.next()).value).toEqual({ status: 'confirmed', txid: 'bb'.repeat(32), height: 201 });
    expect(getPendingReferrerRegistration(ownerPk)).toBeNull();
  });

  it('skips an unchanged script before preparing a proof or signing', async () => {
    statusView = { height: 200, referrers: new Map([[ownerPk,
      { eligible: true, payoutScriptHex }]]) };
    await expect(collect(nodeReferrerRegistration(payoutAddress, ownerPk, undefined)))
      .rejects.toMatchObject({ code: 'REFERRER_PAYOUT_UNCHANGED' });
    expect(mocks.prepareClaim).not.toHaveBeenCalled();
    expect(mocks.backend.sign).not.toHaveBeenCalled();
  });

  it('rejects an owner that is no longer eligible in the latest status view', async () => {
    statusView = { height: 200, referrers: new Map([[ownerPk, { eligible: false }]]) };
    await expect(collect(nodeReferrerRegistration(payoutAddress, ownerPk, undefined)))
      .rejects.toMatchObject({ code: 'BUY_REFERRAL_NOT_ELIGIBLE' });
    expect(mocks.prepareClaim).not.toHaveBeenCalled();
    expect(mocks.backend.sign).not.toHaveBeenCalled();
  });

  it('blocks a conflicting stake script before signing', async () => {
    mocks.prepareClaim.mockRejectedValue(Object.assign(new Error('stake conflict'), {
      code: 'PAYOUT_SCRIPT_IN_USE_BY_STAKE',
    }));
    await expect(collect(nodeReferrerRegistration(payoutAddress, ownerPk, undefined)))
      .rejects.toMatchObject({ code: 'PAYOUT_SCRIPT_IN_USE_BY_STAKE' });
    expect(mocks.backend.sign).not.toHaveBeenCalled();
  });

  it('blocks a change inside the validator grace period before signing', async () => {
    mocks.prepareClaim.mockRejectedValue(Object.assign(new Error('too soon'), {
      code: 'REFERRER_PAYOUT_CHANGE_TOO_SOON',
    }));
    await expect(collect(nodeReferrerRegistration(payoutAddress, ownerPk, undefined)))
      .rejects.toMatchObject({ code: 'REFERRER_PAYOUT_CHANGE_TOO_SOON' });
    expect(mocks.backend.sign).not.toHaveBeenCalled();
  });

  it('waits for the agreed status view to record a confirmed registration instead of failing at once', async () => {
    const recorded = { ...statusView, referrers: new Map([[ownerPk, { payoutScriptHex }]]) };
    const reads = [
      () => Promise.reject(Object.assign(new Error('lagging'), { code: 'NODE_DISAGREEMENT' })),
      () => Promise.resolve(statusView),
      () => Promise.resolve(recorded),
    ];
    const waits: number[] = [];
    let read = 0;
    await expect(waitForRegisteredPayout(() => reads[read++](), ownerPk, payoutScriptHex,
      { attempts: 5, delayMs: 7, wait: async (ms) => { waits.push(ms); } })).resolves.toBe(true);
    expect(read).toBe(3);
    expect(waits).toEqual([7, 7]);
  });

  it('leaves a registration the nodes never show as pending, and passes other errors on', async () => {
    let reads = 0;
    await expect(waitForRegisteredPayout(async () => {
      reads += 1;
      return statusView;
    }, ownerPk, payoutScriptHex, { attempts: 3, delayMs: 1, wait: async () => {} })).resolves.toBe(false);
    expect(reads).toBe(3);
    await expect(waitForRegisteredPayout(() => Promise.reject(Object.assign(new Error('x'), { code: 'OTHER' })),
      ownerPk, payoutScriptHex, { attempts: 3, wait: async () => {} })).rejects.toMatchObject({ code: 'OTHER' });
    expect(() => assertRegisteredPayout(statusView, ownerPk, payoutScriptHex))
      .toThrowError(expect.objectContaining({ code: 'REFERRER_REGISTRATION_NOT_RECORDED' }));
  });
});

describe('nodes batch referrer registration', () => {
  const secondOwnerPk = '456';
  let statusView: Record<string, unknown>;

  beforeEach(() => {
    vi.clearAllMocks();
    clearPendingReferrerRegistration(ownerPk);
    clearPendingReferrerRegistration(secondOwnerPk);
    statusView = { height: 200, referrers: new Map([[ownerPk, { eligible: true }], [secondOwnerPk, { eligible: true }]]) };
    mocks.backend.statusView.mockImplementation(async () => statusView);
    mocks.backend.feeRate.mockResolvedValue({ feeRateSatPerVb: 3 });
    mocks.backend.fundingUtxos.mockResolvedValue([]);
    mocks.backend.carrierSigningPubKeyHex.mockResolvedValue('carrier-pk');
    mocks.backend.sign.mockResolvedValue(['signed-psbt']);
    mocks.getAgreeingNodesForWallet.mockResolvedValue({
      writesPaused: false, nodes: [{ url: 'https://node.example', height: 200 }],
    });
    mocks.readNodeWalletCursor.mockResolvedValue({ listings: [] });
    mocks.getActiveDerivedWallet.mockReturnValue({ seed: 'fixture-seed' });
    const main = selection(null, 200);
    main.identities.push({ code: 'rzref1second', ownerPk: secondOwnerPk, keyIndex: 5, payoutScriptHex: null });
    mocks.loadOwnReferralCode.mockResolvedValue(main);
    mocks.confirmReferrerPayoutSeq.mockImplementation(async (_nodes: unknown, owner: string) => ({
      payoutSeq: owner === ownerPk ? '0' : '3', agreedNodes: 1,
    }));
    mocks.splitCarrierFunding.mockReturnValue({ carrier: { txid: 'aa'.repeat(32), index: 0,
      address: payoutAddress, amountSats: '300000' } });
    mocks.loadDeriveMintOneTimeKeyFromSeed.mockResolvedValue(async ({ keyIndex }: { keyIndex: number }) => ({
      buyerPk: keyIndex === 2 ? ownerPk : secondOwnerPk, buyerSpendSecret: `secret-${keyIndex}`,
    }));
    mocks.loadDeriveBuyerOneTimeKeyFromSeed.mockResolvedValue(async () => ({
      buyerPk: secondOwnerPk, buyerSpendSecret: 'fixture-buy-spend-secret',
    }));
    mocks.prepareReferrerRegistrations.mockImplementation(async ({ registrationOwnerIds }: { registrationOwnerIds: string[] }) =>
      registrationOwnerIds.map((ownerId) => ({ ownerId, claimPayloadHash: `hash-${ownerId}` })));
    mocks.proveClaimOwners.mockImplementation(async (owners: Array<{ ownerId: string }>, hash: string) =>
      owners.map(({ ownerId }) => ({ ownerId, proof: `proof-${ownerId}-${hash}` })));
    mocks.buildReferrerRegistrations.mockResolvedValue({ psbts: ['commit-1', 'reveal-1', 'commit-2', 'reveal-2'], signingPlan: [] });
    mocks.sendAndFollow.mockImplementation(async function *() {
      yield { status: 'mempool', txid: 'cc'.repeat(32) };
      statusView = { height: 201, referrers: new Map([
        [ownerPk, { eligible: true, payoutScriptHex }], [secondOwnerPk, { eligible: true, payoutScriptHex }],
      ]) };
      yield { status: 'confirmed', txid: 'cc'.repeat(32), height: 201 };
    });
  });

  it('registers every selected identity in one signing step, each with its own payout sequence and proof', async () => {
    const transaction = nodeReferrerRegistrations(payoutAddress, [ownerPk, secondOwnerPk], undefined);
    expect((await transaction.next()).value).toEqual({ status: 'mempool', txid: 'cc'.repeat(32) });
    expect(getPendingReferrerRegistration(ownerPk)).toEqual({ ownerPk, scriptHex: payoutScriptHex, txid: 'cc'.repeat(32) });
    expect(getPendingReferrerRegistration(secondOwnerPk))
      .toEqual({ ownerPk: secondOwnerPk, scriptHex: payoutScriptHex, txid: 'cc'.repeat(32) });
    expect((await transaction.next()).value).toEqual({ status: 'confirmed', txid: 'cc'.repeat(32), height: 201 });
    expect(getPendingReferrerRegistration(ownerPk)).toBeNull();
    expect(getPendingReferrerRegistration(secondOwnerPk)).toBeNull();
    const options = {
      registrationOwnerIds: [ownerPk, secondOwnerPk],
      referrerPayoutScriptHex: payoutScriptHex,
      confirmedPayoutSeqs: { [ownerPk]: '0', [secondOwnerPk]: '3' },
      feeRateSatVb: 3,
      carrierSigningPubKeyHex: 'carrier-pk',
    };
    expect(mocks.prepareReferrerRegistrations).toHaveBeenCalledWith(expect.objectContaining(options));
    expect(mocks.buildReferrerRegistrations).toHaveBeenCalledWith(expect.objectContaining({
      ...options,
      proofResults: [
        { ownerId: ownerPk, proof: `proof-${ownerPk}-hash-${ownerPk}` },
        { ownerId: secondOwnerPk, proof: `proof-${secondOwnerPk}-hash-${secondOwnerPk}` },
      ],
    }));
    // One output funds the whole chain of commits, so the carrier is picked for two of them.
    expect(mocks.splitCarrierFunding.mock.calls[0][4]).toBe(2);
    expect(mocks.backend.sign).toHaveBeenCalledTimes(1);
  });

  it('uses a BUY spend key for a BUY identity in batch registration', async () => {
    const main = selection(null, 200);
    main.identities.push({ code: 'rzref1second', ownerPk: secondOwnerPk,
      keyIndex: '6325168098907922289', keySource: 'buy', payoutScriptHex: null });
    mocks.loadOwnReferralCode.mockResolvedValue(main);
    expect((await collect(nodeReferrerRegistrations(payoutAddress, [ownerPk, secondOwnerPk], undefined))).map((state) => state.status))
      .toEqual(['mempool', 'confirmed']);
    expect(mocks.proveClaimOwners).toHaveBeenCalledWith(
      [{ ownerId: secondOwnerPk, spendSecret: 'fixture-buy-spend-secret' }],
      `hash-${secondOwnerPk}`, undefined);
  });

  it('refuses an identity that is not the wallet\'s, and more than eight at once, before any proof', async () => {
    await expect(collect(nodeReferrerRegistrations(payoutAddress, [ownerPk, '999'], undefined)))
      .rejects.toMatchObject({ code: 'REFERRER_OWNER_CHANGED' });
    const nine = Array.from({ length: 9 }, (_, index) => String(index));
    await expect(collect(nodeReferrerRegistrations(payoutAddress, nine, undefined)))
      .rejects.toMatchObject({ code: 'REFERRER_OWNER_CHANGED' });
    expect(mocks.proveClaimOwners).not.toHaveBeenCalled();
    expect(mocks.backend.sign).not.toHaveBeenCalled();
  });

  it('skips a script an identity already has before preparing anything', async () => {
    statusView = { height: 200, referrers: new Map([
      [ownerPk, { eligible: true }], [secondOwnerPk, { eligible: true, payoutScriptHex }],
    ]) };
    await expect(collect(nodeReferrerRegistrations(payoutAddress, [ownerPk, secondOwnerPk], undefined)))
      .rejects.toMatchObject({ code: 'REFERRER_PAYOUT_UNCHANGED' });
    expect(mocks.prepareReferrerRegistrations).not.toHaveBeenCalled();
  });
});
