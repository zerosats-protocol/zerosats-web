import { describe, expect, it, vi } from 'vitest';
import { RULE_VERSION_1, RULE_VERSION_2, writeOperations, writeRules } from './helpers/node-write-backend';
import { canStakeWithNodePublicKey, normalizeNodePublicKey } from '../src/wallet/stake-node-public-key';

const mocks = vi.hoisted(() => ({
  proofInput: null as Record<string, unknown> | null,
  selectedAmountAtomic: null as bigint | null,
  walletLoadCalls: 0,
  recordedViewKeyIndexes: [] as number[],
  stakeStatusView: null as Record<string, unknown> | null,
}));

// The root check and the unspent proof have their own tests (agreed-note-root, unspent-nullifiers); here both hold.
vi.mock('../src/wallet/agreed-note-root', () => ({ requireAgreedNoteRoot: async () => undefined }));
vi.mock('../src/wallet/unspent-nullifiers', () => ({ requireUnspentNotes: async () => undefined }));
vi.mock('../src/api/node-wallet-balance', () => ({
  // Every scanned note available, as the balance would count them (readSpendableWalletNotes).
  readNodeWalletSpendState: async () => {
    const cursor = { notes: [{ commitment: 'stake-input', spent: false as const }], noteTree: {} };
    return { cursor, availableCommitments: new Set(cursor.notes.map((note: { commitment?: string }) => note.commitment)) };
  },
}));
vi.mock('../src/wallet/key-derivation', () => ({
  getActiveDerivedWallet: () => ({ ownerPk: 'owner', seed: 'seed' }),
}));
vi.mock('../src/wallet/view-key-indexes', () => ({
  // Names the storage slot of the pending-spend tags; these tests run without browser storage.
  walletStorageKey: async (prefix: string, network: string) => `${prefix}:${network}:test-wallet`,
  getUsedViewKeyIndexes: async () => [],
  recordUsedViewKeyIndex: async (_network: string, _identity: unknown, keyIndex: number) => {
    mocks.recordedViewKeyIndexes.push(keyIndex);
  },
}));
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: async () => {
    mocks.walletLoadCalls += 1;
    return {
      createStakeProofInBrowser: async (input: Record<string, unknown>) => {
        mocks.proofInput = input;
        return { changeViewKeyIndex: 4, refundViewKeyIndex: 5 };
      },
      createWalletNoteTree: () => ({}),
      buildStake: async (input: { statusView: Record<string, unknown> }) => {
        mocks.stakeStatusView = input.statusView;
        return { psbts: [], signingPlan: [] };
      },
    };
  },
}));
vi.mock('../src/wallet/node-tx-backend', async () => (await import('./helpers/node-write-backend')).withWriteBackend({
  nodeTxBackend: async () => ({
    statusView: async () => ({ config: {}, proofKeys: { stake: {} } }),
    feeRate: async () => ({ feeRateSatPerVb: 1 }),
    fundingUtxos: async () => [],
    carrierSigningPubKeyHex: async () => '34'.repeat(32),
    sign: async () => [],
  }),
}));
vi.mock('../src/wallet/node-transaction-shared', () => ({
  codedError: (code: string, message: string) => Object.assign(new Error(message), { code }),
  CONFIRMATION_TIMEOUT_MS: 60_000,
  resolveSelectedInputs: async () => [{ note: { commitment: 'stake-input' }, spendSecret: 'secret' }],
  // Confirms at once, so the flow records what it used.
  sendAndFollow: async function *(_backend: unknown, _psbts: unknown, onConfirmed: () => Promise<void>,
    _step: unknown, _afterConfirmed: unknown, onPossiblyBroadcast: () => void) {
    onPossiblyBroadcast();
    await onConfirmed();
    yield { status: 'confirmed', txid: 'ab'.repeat(32), height: 7 };
  },
  splitCarrierFunding: () => ({ carrier: {}, funding: [{}] }),
}));
vi.mock('../src/wallet/proof-reveal-change', () => ({
  selectStakeRevealFundingOutput: () => ({ outputs: [], fundingUtxo: {} }),
}));
vi.mock('../src/wallet/proof-sources', () => ({ proofBytes: async () => new Uint8Array() }));
vi.mock('../src/wallet/stake-address', () => ({ stakePayoutScriptHex: () => '51' }));
// A signet page: its minimum STAKE under rule version 1 (the mocked nodes' version) is 1,000 ZSAT.
vi.mock('../src/node/network', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/node/network')>(), ACTIVE_NETWORK: 'signet',
}));
vi.mock('../src/wallet/stake-planning', () => ({
  selectStakeNotes: (_browser: unknown, _notes: unknown, amountAtomic: bigint) => {
    mocks.selectedAmountAtomic = amountAtomic;
    return { step: 'SPEND', stepsAfterThis: 0, inputs: [{}] };
  },
}));
vi.mock('../src/wallet/node-transfer', () => ({
  buildNodeMergeStep: vi.fn(),
  nextNodeViewKeyIndex: () => 0,
}));

const { nodeStake } = await import('../src/wallet/node-stake');
const { readSpendableWalletNotes } = await import('../src/wallet/spendable-wallet-notes');

describe('STAKE node public key', () => {
  it('accepts a valid 32-byte x-only hex value', () => {
    expect(normalizeNodePublicKey('ab'.repeat(32))).toBe('ab'.repeat(32));
  });

  it('rejects a value with the wrong length using its error code', () => {
    expect(() => normalizeNodePublicKey('ab'.repeat(31))).toThrowError(
      expect.objectContaining({ code: 'STAKE_NODE_PUBLIC_KEY_INVALID' }),
    );
  });

  it('rejects non-hex characters using its error code', () => {
    expect(() => normalizeNodePublicKey(`${'a'.repeat(63)}g`)).toThrowError(
      expect.objectContaining({ code: 'STAKE_NODE_PUBLIC_KEY_INVALID' }),
    );
  });

  it('normalizes uppercase public key hex to lowercase', () => {
    expect(normalizeNodePublicKey('AB'.repeat(32))).toBe('ab'.repeat(32));
  });

  it('blocks staking without a valid public key', () => {
    expect(canStakeWithNodePublicKey('')).toBe(false);
    expect(canStakeWithNodePublicKey('cd'.repeat(32))).toBe(true);
  });

  it('passes the normalized field key to STAKE proof, not the carrier key', async () => {
    mocks.proofInput = null;
    const generator = nodeStake('bcrt1payout', '12'.repeat(31) + 'AB', undefined, undefined);
    await generator.next();
    const proofInput = mocks.proofInput as Record<string, unknown> | null;
    expect(proofInput?.nodeSignPk).toBe('12'.repeat(31) + 'ab');
    expect(proofInput?.nodeSignPk).not.toBe('34'.repeat(32));
  });

  it('passes the chosen amount to note selection and the STAKE proof', async () => {
    mocks.proofInput = null;
    mocks.selectedAmountAtomic = null;
    writeOperations.length = 0;
    const generator = nodeStake('bcrt1payout', 'cd'.repeat(32), 100_000_000_000n, undefined);
    await generator.next();
    // The agreeing nodes' rule version is set before the amount is checked and again before the STAKE is built.
    expect(writeOperations).toEqual(['STAKE', 'STAKE']);
    expect(mocks.selectedAmountAtomic).toBe(100_000_000_000n);
    const proofInput = mocks.proofInput as Record<string, unknown> | null;
    expect(proofInput?.stakeAtomic).toBe(100_000_000_000n);
  });

  it('defaults a signet STAKE proof to the agreed rule version\'s minimum, 1,000 ZSAT', async () => {
    mocks.proofInput = null;
    mocks.selectedAmountAtomic = null;
    const generator = nodeStake('bcrt1payout', 'cd'.repeat(32), undefined, undefined);
    await generator.next();
    expect(mocks.selectedAmountAtomic).toBe(100_000_000_000n);
    const proofInput = mocks.proofInput as Record<string, unknown> | null;
    expect(proofInput?.stakeAtomic).toBe(100_000_000_000n);
  });

  it('records both view key indexes the stake proof allocated, change and unstake refund', async () => {
    mocks.recordedViewKeyIndexes = [];
    const generator = nodeStake('bcrt1payout', 'cd'.repeat(32), undefined, undefined);
    while (!(await generator.next()).done) { /* runs the flow to its end */ }
    expect(mocks.recordedViewKeyIndexes).toEqual([4, 5]);
  });

  // E6 case 5: the block of a confirmed STAKE can be dropped by a reorg, and its note then shows as unspent.
  it('does not offer the notes of a confirmed STAKE again when the chain shows them as unspent', async () => {
    const generator = nodeStake('bcrt1payout', 'cd'.repeat(32), undefined, undefined);
    let last: unknown;
    for (let step = await generator.next(); !step.done; step = await generator.next()) last = step.value;
    expect(last).toMatchObject({ status: 'confirmed' });
    const { cursor, notes } = await readSpendableWalletNotes({ ownerPk: 'owner', seed: '11'.repeat(32) });
    expect(cursor.notes).toHaveLength(1);
    expect(notes).toEqual([]);
  });

  it('refuses an amount below the agreed rule version\'s minimum before selecting notes', async () => {
    mocks.selectedAmountAtomic = null;
    await expect(nodeStake('bcrt1payout', 'cd'.repeat(32), 99_999_999_999n, undefined).next())
      .rejects.toMatchObject({ code: 'STAKE_AMOUNT_BELOW_MINIMUM' });
    expect(mocks.selectedAmountAtomic).toBeNull();
  });

  it('builds after H with the agreed status view at rule version 2 and that version\'s minimum (W3)', async () => {
    writeRules.current = RULE_VERSION_2;
    try {
      mocks.selectedAmountAtomic = null;
      writeOperations.length = 0;
      const generator = nodeStake('bcrt1payout', 'cd'.repeat(32), undefined, undefined);
      while (!(await generator.next()).done) { /* runs the flow to its end */ }
      expect(writeOperations).toEqual(['STAKE', 'STAKE']);
      // Rule version 2 changes no number: the minimum stays 1,000 ZSAT on signet.
      expect(mocks.selectedAmountAtomic).toBe(100_000_000_000n);
      expect(mocks.stakeStatusView?.ruleVersion).toBe(2);
    } finally {
      writeRules.current = RULE_VERSION_1;
    }
  });

  it('rejects an invalid key before calling the wallet', async () => {
    mocks.proofInput = null;
    mocks.walletLoadCalls = 0;
    const generator = nodeStake('bcrt1payout', 'invalid', undefined, undefined);
    await expect(generator.next()).rejects.toMatchObject({ code: 'STAKE_NODE_PUBLIC_KEY_INVALID' });
    expect(mocks.proofInput).toBeNull();
    expect(mocks.walletLoadCalls).toBe(0);
  });
});
