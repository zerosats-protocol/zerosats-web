import { beforeEach, describe, expect, it, vi } from 'vitest';
import { protocolDestinations, scriptHexToBitcoinAddress } from 'zerosats-validator/consensus/browser';
import type { TransactionState, TransactionSummary } from '../src/api/types';
import { ACTIVE_NETWORK } from '../src/node/network';

const mocks = vi.hoisted(() => ({
  buildMint: vi.fn(),
  prepareClaim: vi.fn(),
  buildClaim: vi.fn(),
  buildVoucherBuy: vi.fn(),
  sign: vi.fn(),
  release: vi.fn(),
  mark: vi.fn(),
  statusView: {} as Record<string, unknown>,
  secondNodeRequired: false,
  rootConfirmed: undefined as boolean | undefined,
  agreeingNodes: 2,
}));
// The nodes the build is configured with: two when the second-node rule applies (second-node-rule.ts).
vi.mock('../src/build-mode', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/build-mode')>();
  return { ...original, get NODE_URLS() {
    return mocks.secondNodeRequired ? ['https://node-1.test', 'https://node-2.test'] : original.NODE_URLS;
  } };
});
vi.mock('../src/api/node-data-source', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/api/node-data-source')>(),
  // Nineteenth review L-3: MINT takes the count from its write backend's check (mocks.agreeingNodes); this separate
  // check always finds two.
  getAgreeingNodesForWallet: async () => ({ nodes: [{}, {}] }),
}));

vi.mock('../src/wallet/key-derivation', () => ({
  getActiveDerivedWallet: () => ({ ownerPk: '3', seed: '11'.repeat(32), spendSecret: '5' }),
}));
vi.mock('../src/wallet/node-wallet', () => ({ getNodeWallet: () => null }));
vi.mock('../src/wallet/node-tx-backend', async () => (await import('./helpers/node-write-backend')).withWriteBackend({
  nodeTxBackend: async () => ({
    statusView: async () => mocks.statusView,
    feeRate: async () => ({ feeRateSatPerVb: 2 }),
    fundingUtxos: async () => [{ txid: 'c'.repeat(64), index: 0 }],
    carrierSigningPubKeyHex: async () => 'cc'.repeat(32),
    sign: mocks.sign,
  }),
}));
vi.mock('../src/api/node-wallet-balance', () => {
  const cursor = async () => ({ listings: [], nextMintKeyIndex: 0, claims: [], rootConfirmed: mocks.rootConfirmed,
    entitlements: [
    { entitlementIds: ['record-1'], ownerPk: '3', valueAtomic: '100000000000', height: 5 },
  ] });
  return { readNodeWalletCursor: cursor, readNodeWalletSpendState: async () => ({ cursor: await cursor() }) };
});
vi.mock('../src/wallet/node-transaction-shared', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/node-transaction-shared')>(),
  splitCarrierFunding: () => ({ carrier: { txid: 'c'.repeat(64), index: 0 }, funding: [] }),
}));
vi.mock('../src/wallet/wallet-utxos', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/wallet-utxos')>(),
  builderUtxo: (utxo: unknown) => utxo,
}));
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: async () => ({
    buildMint: mocks.buildMint, prepareClaim: mocks.prepareClaim, buildClaim: mocks.buildClaim,
    buildVoucherBuy: mocks.buildVoucherBuy,
    releaseUnsignedMintKeyIndex: mocks.release, markMintKeyIndexSigning: mocks.mark,
    createRandomBuyerKeyIndex: () => '7', MINT_KEY_SCAN_GAP_LIMIT: 20,
  }),
}));
vi.mock('../src/wallet/settlement-browser-loader', () => ({
  loadDeriveBuyerOneTimeKeyFromSeed: async () => async () => ({ buyerPk: '9' }),
  loadDeriveMintOneTimeKeyFromSeed: async () => async () => ({ buyerPk: '8', buyerSpendSecret: '6' }),
}));
vi.mock('../src/wallet/mint-spend-keys', () => ({ deriveMintSpendKeys: async () => [] }));
vi.mock('../src/wallet/claim-owner-selection', () => ({
  claimOwnerSpendKey: () => ({ ownerPk: '3', spendSecret: '5' }),
}));
vi.mock('../src/wallet/claim-owner-proofs', () => ({ proveClaimOwners: async () => [] }));
vi.mock('../src/wallet/voucher-spend-keys', () => ({ usedVoucherKeyIndexesFromScan: async () => [] }));
vi.mock('../src/wallet/view-key-indexes', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/view-key-indexes')>(),
  getUsedViewKeyIndexes: async () => [], recordUsedVoucherKeyIndex: async () => undefined,
  recordUsedViewKeyIndex: async () => undefined,
}));

import { runNodeTransaction } from '../src/wallet/node-transactions';
import { writeAgreeingNodes } from './helpers/node-write-backend';

Object.defineProperty(writeAgreeingNodes, 'current', { get: () => mocks.agreeingNodes });

// The scripts consensus requires a MINT to pay (M1: invented ones here hid that the page showed another payee).
const TREASURY = protocolDestinations(ACTIVE_NETWORK).treasuryScriptHex as string;
const VOUCHERS = protocolDestinations(ACTIVE_NETWORK).voucherPayoutScriptHex as string;
const address = (scriptHex: string) => scriptHexToBitcoinAddress(scriptHex, ACTIVE_NETWORK);
// What the buyer confirmed: 1 share for 50,000 sats to the treasury and 2,000 sats for the vouchers.
const mintSummary = {
  kind: 'mint', mintShares: 1, networkFeeSats: 500n, burnSats: 0n,
  outputs: [
    { destination: address(TREASURY), destinationKind: 'address', amount: 50_000n, purpose: 'mint' },
    { destination: address(VOUCHERS), destinationKind: 'address', amount: 2_000n, purpose: 'vouchers' },
  ],
} as TransactionSummary;
// buildMint's real outputs (validator wallet-api/mint.mjs): the P2A marker first, which has no address, then the
// treasury and voucher payments, then any change; sats as numbers.
const P2A = '51024e73';
const mintDraft = (treasurySats: number, treasuryScript = TREASURY) => ({
  psbts: ['p'], signingPlan: [], paymentChoices: { selectedTreasurySats: String(treasurySats) },
  outputs: [{ sats: 240, scriptHex: P2A }, { sats: treasurySats, scriptHex: treasuryScript },
    { sats: 2_000, scriptHex: VOUCHERS }, { sats: 91_234, scriptHex: '5120' + '99'.repeat(32) }],
});

async function firstState(summary: TransactionSummary): Promise<TransactionState | undefined> {
  const states: TransactionState[] = [];
  for await (const state of runNodeTransaction(summary)) {
    states.push(state);
    if (state.status === 'failed' || states.length > 2) break;
  }
  return states.find((state) => state.status === 'failed');
}

beforeEach(() => {
  mocks.sign.mockReset().mockRejectedValue(Object.assign(new Error('stop after signing'), { code: 'SIGN_STOP' }));
  mocks.buildMint.mockReset();
  mocks.release.mockReset();
  mocks.mark.mockReset();
  mocks.prepareClaim.mockReset();
  mocks.buildClaim.mockReset().mockResolvedValue({ psbts: ['p'], signingPlan: [] });
});

// The audit after C1 (Fable review 2026-11-25): MINT and CLAIM confirmations were built from one node's display data
// while the builders read the agreed status view; nothing compared the two before signing.
describe('a MINT is signed only for the payment the buyer confirmed', () => {
  beforeEach(() => {
    mocks.statusView = { height: 100, mint: { closeHeight: 10_000, mintedShares: 0 } };
  });

  // CTO 12-08 (validator 97a1c6855): a MINT stopped before any signing request gives its key index back, so the MINT
  // confirmed again is built on the same index; the live 9ceebb6 refused that rebuild ("mintKeyIndex 0 was already
  // used") until a page reload.
  it('refuses a MINT the agreed state prices higher (the next stage) than the confirmation showed', async () => {
    const draft = mintDraft(60_000);
    mocks.buildMint.mockResolvedValue(draft);
    expect(await firstState(mintSummary)).toMatchObject({ reason: { code: 'MINT_TERMS_CHANGED' } });
    expect(mocks.sign).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledExactlyOnceWith(draft);
    expect(mocks.mark).not.toHaveBeenCalled();
  });

  it('refuses a MINT that pays the treasury amount to another script than the one shown', async () => {
    mocks.buildMint.mockResolvedValue(mintDraft(50_000, '0014' + 'ee'.repeat(20)));
    expect(await firstState(mintSummary)).toMatchObject({ reason: { code: 'MINT_TERMS_CHANGED' } });
    expect(mocks.sign).not.toHaveBeenCalled();
  });

  it('refuses a draft paying another treasury script when the confirmation shows only a label (L1)', async () => {
    const labelled = { ...mintSummary, outputs: mintSummary.outputs.map((output) => ({ ...output,
      destination: 'not configured', destinationKind: 'label' as const })) };
    mocks.buildMint.mockResolvedValue(mintDraft(50_000, '0014' + 'ee'.repeat(20)));
    expect(await firstState(labelled)).toMatchObject({ reason: { code: 'MINT_TERMS_CHANGED' } });
    mocks.buildMint.mockResolvedValue(mintDraft(50_000));
    expect(await firstState(labelled)).toMatchObject({ reason: { code: 'SIGN_STOP' } });
  });

  it('signs the MINT whose payments are the confirmed ones', async () => {
    const draft = mintDraft(50_000);
    mocks.buildMint.mockResolvedValue(draft);
    expect(await firstState(mintSummary)).toMatchObject({ reason: { code: 'SIGN_STOP' } });
    expect(mocks.sign).toHaveBeenCalledTimes(1);
    // Marked used before the wallet is asked to sign, and kept used although signing failed (CTO 12-08).
    expect(mocks.mark).toHaveBeenCalledExactlyOnceWith(draft);
    expect(mocks.mark.mock.invocationCallOrder[0]).toBeLessThan(mocks.sign.mock.invocationCallOrder[0]);
    expect(mocks.release).not.toHaveBeenCalled();
  });

  // E4: the validator refuses the index of a signing request for as long as the page lives, so the next MINT moves on.
  it('builds the next MINT on another key index after a signing request', async () => {
    mocks.buildMint.mockResolvedValue(mintDraft(50_000));
    await firstState(mintSummary);
    await firstState(mintSummary);
    const [first, second] = mocks.buildMint.mock.calls.map(([input]) => input.mintKeyIndex);
    expect(second).toBe(first + 1);
  });

  // Scan v2, item 6 (M19): the MINT key index must not rest on one node's scan.
  it('waits for another node to confirm the scan when two or more nodes are configured', async () => {
    mocks.buildMint.mockResolvedValue(mintDraft(50_000));
    mocks.secondNodeRequired = true;
    try {
      expect(await firstState(mintSummary)).toMatchObject({ reason: { code: 'MINT_SCAN_UNCONFIRMED' } });
      expect(mocks.buildMint).not.toHaveBeenCalled();
      mocks.rootConfirmed = true;
      expect(await firstState(mintSummary)).toMatchObject({ reason: { code: 'SIGN_STOP' } });
      // Scan v2, item 7: and two nodes must agree now, also when the pool has shrunk to one.
      mocks.agreeingNodes = 1;
      expect(await firstState(mintSummary)).toMatchObject({ reason: { code: 'SINGLE_NODE_SPEND_BLOCKED' } });
    } finally {
      Object.assign(mocks, { secondNodeRequired: false, rootConfirmed: undefined, agreeingNodes: 2 });
    }
  });

  it('ends minting from the agreed status view\'s mint, not one node\'s /mint/stage', async () => {
    mocks.statusView = { height: 10_000, mint: { closeHeight: 10_000, mintedShares: 0 } };
    expect(await firstState(mintSummary)).toMatchObject({ reason: { code: 'MINT_ENDED' } });
    expect(mocks.buildMint).not.toHaveBeenCalled();
  });
});

describe('a CLAIM is signed only for the amount the confirmation showed', () => {
  const claimSummary = (claimAmountAtomic?: bigint) => ({
    kind: 'claim', claimRecordIds: ['record-1'], networkFeeSats: 500n, burnSats: 0n, outputs: [],
    ...(claimAmountAtomic === undefined ? {} : { claimAmountAtomic }),
  }) as TransactionSummary;

  beforeEach(() => {
    mocks.statusView = { height: 20_000 };
  });

  it('refuses a CLAIM whose agreed entitlement differs from what the scan showed', async () => {
    mocks.prepareClaim.mockResolvedValue({ valueAtomic: '90000000000', claimPayloadHash: '1' });
    expect(await firstState(claimSummary(100_000_000_000n)))
      .toMatchObject({ reason: { code: 'CLAIM_TERMS_CHANGED' } });
    expect(mocks.buildClaim).not.toHaveBeenCalled();
    // A confirmation without the exact amount is refused as well.
    mocks.prepareClaim.mockResolvedValue({ valueAtomic: '100000000000', claimPayloadHash: '1' });
    expect(await firstState(claimSummary())).toMatchObject({ reason: { code: 'CLAIM_TERMS_CHANGED' } });
  });

  it('signs the CLAIM that claims the confirmed amount', async () => {
    mocks.prepareClaim.mockResolvedValue({ valueAtomic: '100000000000', claimPayloadHash: '1' });
    expect(await firstState(claimSummary(100_000_000_000n))).toMatchObject({ reason: { code: 'SIGN_STOP' } });
    expect(mocks.buildClaim).toHaveBeenCalledTimes(1);
  });
});

describe('the exact amount a CLAIM confirmation carries', () => {
  it('is the records\' atomic total', async () => {
    const { atomicZsat, sumAtomicZsat } = await import('../src/market/atomic-zsat');
    expect(sumAtomicZsat([{ amountAtomic: atomicZsat(150_000_000n) }, { amountAtomic: atomicZsat(1n) }]))
      .toBe(150_000_001n);
    expect(sumAtomicZsat([])).toBe(0n);
  });
});

describe('a VOUCHER_BUY is signed only for the payment the confirmation showed', () => {
  const summary = { kind: 'voucher-buy', voucherBuyCount: 5, networkFeeSats: 500n, burnSats: 0n,
    outputs: [{ destination: 'protocol-voucher-wallet', destinationKind: 'label', amount: 5_000n, purpose: 'pay' }],
  } as TransactionSummary;
  const draft = (voucherPaymentSats: string) => ({ psbts: ['a', 'b'], signingPlan: [], voucherKeyIndex: 0,
    viewKeyIndex: 0, voucherPaymentSats });

  it('refuses a draft that pays another amount, and signs the confirmed one', async () => {
    mocks.statusView = { height: 100 };
    mocks.buildVoucherBuy.mockResolvedValue(draft('6000'));
    expect(await firstState(summary)).toMatchObject({ reason: { code: 'VOUCHER_BUY_TERMS_CHANGED' } });
    expect(mocks.sign).not.toHaveBeenCalled();
    mocks.buildVoucherBuy.mockResolvedValue(draft('5000'));
    expect(await firstState(summary)).toMatchObject({ reason: { code: 'SIGN_STOP' } });
  });
});
