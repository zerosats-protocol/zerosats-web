import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransactionState, TransactionSummary } from '../src/api/types';
import type { ScannedNote } from '../src/wallet/scan-cursor';

// A semi-privacy voucher transfer whose vouchers sit in more notes than one transaction can spend first merges notes,
// then sends. Each step reads the wallet again, uses its own change view key, and the recipient is paid only by the
// last step. The real note selection runs here; the transaction builder and the broadcast are stand-ins.
const mocks = vi.hoisted(() => ({
  notes: [] as Array<Record<string, unknown>>,
  built: [] as Array<Record<string, unknown>>,
  recorded: [] as number[],
  broadcastFailsAtStep: 0,
  refusedAtStep: 0,
  refusalCode: '',
  holdMs: 0,
}));

vi.mock('../src/node/network', () => ({ ACTIVE_NETWORK: 'regtest' }));
vi.mock('../src/api/node-data-source', () => ({ getNodeClient: async () => ({ url: 'https://node.example/' }) }));
// The root check and the unspent proof have their own tests (agreed-note-root, unspent-nullifiers); here both hold.
vi.mock('../src/wallet/agreed-note-root', () => ({ requireAgreedNoteRoot: async () => undefined }));
vi.mock('../src/wallet/unspent-nullifiers', () => ({ requireUnspentNotes: async () => undefined }));
vi.mock('../src/api/node-wallet-balance', () => ({
  readNodeWalletCursor: async () => ({ notes: mocks.notes, noteTree: {} }),
  // Every scanned note available, as the balance would count them (readSpendableWalletNotes).
  readNodeWalletSpendState: async () => {
    const cursor = { notes: mocks.notes, noteTree: {} };
    return { cursor, availableCommitments: new Set(cursor.notes.map((note: { commitment?: string }) => note.commitment)) };
  },
  forgetNodeWalletScan: () => undefined,
}));
vi.mock('../src/wallet/key-derivation', () => ({
  getActiveDerivedWallet: () => ({ ownerPk: '123', seed: 'seed' }),
}));
vi.mock('../src/wallet/view-key-indexes', () => ({
  walletStorageKey: async (prefix: string, network: string) => `${prefix}:${network}:semi-merge-wallet`,
  getUsedViewKeyIndexes: async () => mocks.recorded,
  recordUsedViewKeyIndex: async (_network: string, _identity: unknown, index: number) => {
    mocks.recorded.push(index);
  },
}));
vi.mock('../src/wallet/node-transfer', () => ({
  transferProofResult: (result: unknown) => result,
  transferStatusView: (view: unknown) => view,
  // Stands in for proving and signing: the step spends its inputs into one note that carries all their vouchers.
  buildAndSignTransferStep: async (step: { inputs: Array<{ note: ScannedNote }>; recipientAddress: string | null;
    recipientCredits?: number }) => {
    if (mocks.refusedAtStep === mocks.built.length + 1) {
      throw Object.assign(new Error('refused before signing'), { code: mocks.refusalCode });
    }
    mocks.built.push({
      inputs: step.inputs.map((input) => input.note.commitment),
      recipientAddress: step.recipientAddress,
      recipientCredits: step.recipientCredits,
    });
    return { backend: { step: mocks.built.length }, signedPsbts: ['psbt'], changeViewKeyIndex: 10 + mocks.built.length,
      inputs: step.inputs };
  },
}));
vi.mock('../src/wallet/node-transaction-shared', () => ({
  CONFIRMATION_POLL_MS: 1,
  // 0: the tests name their notes alike, so none is held from one to the next.
  get CONFIRMATION_TIMEOUT_MS() { return mocks.holdMs; },
  codedError: (code: string, message: string) => Object.assign(new Error(message), { code }),
  resolveSelectedInputs: async (selected: ScannedNote[]) => selected.map((note) => ({ note, spendSecret: 's' })),
  // Stands in for broadcast and confirmation; a confirmed merge replaces its inputs with one merged note.
  sendAndFollow: async function* (
    backend: { step: number }, _psbts: string[], afterBroadcast: (txid: string) => Promise<void>,
    operationStep: unknown, _afterConfirmed: unknown, onPossiblyBroadcast: () => void,
  ): AsyncGenerator<TransactionState> {
    if (mocks.broadcastFailsAtStep === backend.step) {
      throw Object.assign(new Error('node refused the transaction'), { code: 'TRANSACTION_NOT_SENT' });
    }
    onPossiblyBroadcast();
    const txid = String(backend.step).repeat(64);
    await afterBroadcast(txid);
    const spent = mocks.built[backend.step - 1].inputs as string[];
    const merged = mocks.notes.filter((note) => spent.includes(String(note.commitment)))
      .reduce((sum, note) => sum + Number(note.credits), 0);
    mocks.notes = [
      ...mocks.notes.filter((note) => !spent.includes(String(note.commitment))),
      ...(mocks.built[backend.step - 1].recipientAddress === null ? [voucherNote(`ee0${backend.step}`, merged)] : []),
    ];
    yield { status: 'confirmed', txid, height: 100 + backend.step, operationStep } as TransactionState;
  },
}));

vi.mock('../src/wallet/node-wallet', () => ({ getNodeWallet: () => null }));
vi.mock('../src/wallet/second-node-rule', () => ({ refuseSpendWithoutRecentSecondNode: () => undefined }));

const { runNodeTransaction } = await import('../src/wallet/node-transactions');
const { WALLET_ERROR_CODES_WITH_COPY } = await import('../src/wallet/error-message-key');
const { nodeVoucherTransfer } = await import('../src/wallet/node-voucher-transfer');

function voucherNote(commitment: string, credits: number): Record<string, unknown> {
  return { commitment, credits: String(credits), spent: false, ownerPk: '123' };
}

async function runSemiTransfer(count: bigint) {
  const summary = {
    kind: 'voucher-transfer',
    voucherTransferRecipient: 'recipient-address',
    voucherTransferCount: count,
    voucherTransferPrivacyMode: 'semi',
  } as unknown as TransactionSummary;
  const states: TransactionState[] = [];
  try {
    for await (const state of nodeVoucherTransfer(summary)) states.push(state);
  } catch (error) {
    return { states, error: error as Error & { code?: string } };
  }
  return { states, error: undefined };
}

beforeEach(() => {
  mocks.built = [];
  mocks.recorded = [];
  mocks.broadcastFailsAtStep = 0;
  mocks.refusedAtStep = 0;
  mocks.holdMs = 0;
});

describe('semi-privacy voucher transfer across several notes', () => {
  it('sends in one step when two notes cover the count', async () => {
    mocks.notes = [voucherNote('a', 2), voucherNote('b', 3)];
    const { states, error } = await runSemiTransfer(5n);

    expect(error).toBeUndefined();
    expect(mocks.built).toEqual([{ inputs: ['b', 'a'], recipientAddress: 'recipient-address', recipientCredits: 5 }]);
    expect(states.at(-1)).toMatchObject({ status: 'confirmed', operationStep: { kind: 'spend', number: 1, total: 1 } });
    expect(mocks.recorded).toEqual([11]);
  });

  it('merges first when the count needs three notes, and pays the recipient only in the last step', async () => {
    mocks.notes = [voucherNote('a', 2), voucherNote('b', 2), voucherNote('c', 2)];
    const { states, error } = await runSemiTransfer(6n);

    expect(error).toBeUndefined();
    expect(mocks.built).toHaveLength(2);
    expect(mocks.built[0]).toMatchObject({ recipientAddress: null, recipientCredits: undefined });
    expect(mocks.built[0].inputs).toHaveLength(2);
    // The second step spends the merged note and the note the merge left alone.
    expect(mocks.built[1]).toMatchObject({ recipientAddress: 'recipient-address', recipientCredits: 6 });
    expect([...(mocks.built[1].inputs as string[])].sort()).toEqual(
      ['a', 'b', 'c'].filter((name) => !(mocks.built[0].inputs as string[]).includes(name)).concat('ee01').sort(),
    );
    expect(states.filter((state) => state.status === 'confirmed').map((state) => state.operationStep)).toEqual([
      { kind: 'merge', number: 1, total: 2 },
      { kind: 'spend', number: 2, total: 2 },
    ]);
    // Each step recorded its own change view key index, after its broadcast.
    expect(mocks.recorded).toEqual([11, 12]);
  });

  it('stops after a merge that the node refused, without sending to the recipient', async () => {
    mocks.notes = [voucherNote('a', 2), voucherNote('b', 2), voucherNote('c', 2)];
    mocks.broadcastFailsAtStep = 1;
    const { error } = await runSemiTransfer(6n);

    expect(error?.code).toBe('TRANSACTION_NOT_SENT');
    expect(mocks.built).toHaveLength(1);
    expect(mocks.built[0].recipientAddress).toBeNull();
    // A step that was never broadcast uses up no view key index.
    expect(mocks.recorded).toEqual([]);
  });

  // Every code with its own copy, and one this site does not know, so a refusal added later is covered as well.
  it('marks any failure after a confirmed merge, and no failure of the merge itself', async () => {
    const statesAt = async (step: number, code: string) => {
      Object.assign(mocks, { built: [], refusedAtStep: step, refusalCode: code,
        notes: [voucherNote('a', 2), voucherNote('b', 2), voucherNote('c', 2)] });
      const states: TransactionState[] = [];
      for await (const state of runNodeTransaction({ kind: 'voucher-transfer', voucherTransferRecipient: 'r',
        voucherTransferCount: 6n, voucherTransferPrivacyMode: 'semi' } as unknown as TransactionSummary)) states.push(state);
      expect(states.filter((state) => state.status === 'confirmed')).toHaveLength(step - 1);
      return states.at(-1);
    };
    for (const code of [...WALLET_ERROR_CODES_WITH_COPY, 'A_CODE_ADDED_LATER']) {
      const onMerge = await statesAt(1, code);
      expect(onMerge).toMatchObject({ status: 'failed', reason: { code } });
      expect(onMerge).not.toHaveProperty('afterMerge');
      expect(await statesAt(2, code)).toEqual({ ...onMerge, afterMerge: true });
    }
  });

  // E6 case 5: the block of a confirmed transfer can be dropped by a reorg, and its notes then show as unspent.
  it('does not send the notes of a confirmed transfer again when the chain shows them as unspent', async () => {
    mocks.holdMs = 60_000;
    const notes = [voucherNote('ea', 2), voucherNote('eb', 3)];
    mocks.notes = notes;
    const first = await runSemiTransfer(5n);
    expect(first.error).toBeUndefined();
    expect(first.states.at(-1)).toMatchObject({ status: 'confirmed' });
    expect(mocks.notes).toEqual([]);
    mocks.notes = notes;
    const states: TransactionState[] = [];
    for await (const state of runNodeTransaction({ kind: 'voucher-transfer', voucherTransferRecipient: 'r',
      voucherTransferCount: 5n, voucherTransferPrivacyMode: 'semi' } as unknown as TransactionSummary)) states.push(state);
    expect(states.at(-1)).toMatchObject({ status: 'failed', reason: { code: 'NOTES_PENDING_CONFIRMATION' } });
    expect(mocks.built).toHaveLength(1);
  });

  it('reports insufficient vouchers before building anything', async () => {
    mocks.notes = [voucherNote('a', 2), voucherNote('b', 2)];
    const { error } = await runSemiTransfer(6n);

    expect(error?.code).toBe('TRANSFER_VOUCHERS_INSUFFICIENT');
    expect(mocks.built).toEqual([]);
  });
});
