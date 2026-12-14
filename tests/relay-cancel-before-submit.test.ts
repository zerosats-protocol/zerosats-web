import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransactionState, TransactionSummary } from '../src/api/types';
import type { TransferRelayQuote } from '../src/wallet/node-transfer-relay';

// A confirmed full-privacy transfer that fails before submitRelayedTransaction must cancel its quote at once, so the
// node releases the notes' nullifiers (NULLIFIER_ALREADY_RESERVED otherwise lasts until the quote TTL). A failed
// submission keeps the quote for relayRetry, and QUOTE_EXPIRED is left to the flow's refresh.
const QUOTE_ID = 'c0ffee00-0000-4000-8000-000000000001';
const NODE_URL = 'https://node.example/';
const QUOTED_NULLIFIERS = ['111', '222'];
const SPENT_COMMITMENT = 'relay-input-commitment';

const mocks = vi.hoisted(() => ({
  cancel: vi.fn(),
  relayNodeCheck: vi.fn(),
  inputCredits: { value: 10n },
  prove: vi.fn(),
  buildDraft: vi.fn(),
  submit: vi.fn(),
  recordViewKeyIndex: vi.fn(),
  unspentProof: [] as unknown[],
  awaitConfirmation: vi.fn(),
}));

vi.mock('../src/api/relay-cancel-quote', () => ({
  cancelUnusedRelayQuote: (...args: unknown[]) => mocks.cancel(...args),
}));
vi.mock('../src/node/network', () => ({ ACTIVE_NETWORK: 'regtest' }));
vi.mock('zerosats-validator/consensus/browser', () => ({
  decodeZsatAddress: () => ({ ownerPk: 7n, viewPkHex: 'ab'.repeat(33) }),
  nextViewKeyIndex: () => 3,
}));
vi.mock('../src/api/node-data-source', () => ({
  getAgreeingNodesForWallet: async () => ({ nodes: [] }),
  getNodeClient: async () => ({ url: NODE_URL }),
}));
vi.mock('../src/wallet/tx-backend', () => ({ agreedRawStatusView: async () => ({}) }));
vi.mock('../src/wallet/relay-node-check', () => ({
  checkRelayNodePayout: (...args: unknown[]) => mocks.relayNodeCheck(...args),
}));
// The root check and the unspent proof have their own tests (agreed-note-root, unspent-nullifiers); here both hold.
vi.mock('../src/wallet/agreed-note-root', () => ({ requireAgreedNoteRoot: async () => undefined }));
vi.mock('../src/wallet/unspent-nullifiers', () => ({ requireUnspentNotes: async () => undefined }));
vi.mock('../src/api/node-wallet-balance', () => ({
  readNodeWalletCursor: async () => ({ notes: [], noteTree: {} }),
  // Every scanned note available, as the balance would count them (readSpendableWalletNotes).
  readNodeWalletSpendState: async () => {
    const cursor = { notes: [] as { commitment?: string }[], noteTree: {} };
    return { cursor, availableCommitments: new Set(cursor.notes.map((note: { commitment?: string }) => note.commitment)) };
  },
  forgetNodeWalletScan: () => undefined,
}));
vi.mock('../src/wallet/key-derivation', () => ({
  getActiveDerivedWallet: () => ({ ownerPk: '123', seed: 'seed' }),
}));
vi.mock('../src/wallet/view-key-indexes', () => ({
  // Names the storage slot of the pending-spend tags; these tests run without browser storage.
  walletStorageKey: async (prefix: string, network: string) => `${prefix}:${network}:test-wallet`,
  getUsedViewKeyIndexes: async () => [0, 1, 2],
  recordUsedViewKeyIndex: (...args: unknown[]) => mocks.recordViewKeyIndex(...args),
}));
vi.mock('../src/wallet/node-tx-backend', async () => (await import('./helpers/node-write-backend')).withWriteBackend({
  nodeTxBackend: async () => ({
    statusView: async () => ({ proofKeys: { transfer: {} } }),
    awaitConfirmation: () => mocks.awaitConfirmation(),
  }),
}));
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: async () => ({
    createWalletNoteTree: () => ({}),
    createTransferProofInBrowser: (...args: unknown[]) => mocks.prove(...args),
    submitRelayedTransaction: (...args: unknown[]) => mocks.submit(...args),
    validNodePayoutScripts: {},
    RELAY_QUOTE_TTL_MILLISECONDS: 120_000,
  }),
}));
vi.mock('../src/wallet/proof-sources', () => ({ proofBytes: async () => new Uint8Array(1) }));
vi.mock('../src/wallet/transfer-voucher-balance', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/transfer-voucher-balance')>(),
  inputVoucherCredits: () => mocks.inputCredits.value,
}));
vi.mock('../src/wallet/node-voucher-selection', () => ({
  selectVoucherNotes: () => ({ step: 'SPEND', stepsAfterThis: 0, inputs: [] }),
}));
vi.mock('../src/wallet/relay-transfer-draft', () => ({
  buildRelayTransferDraft: (...args: unknown[]) => mocks.buildDraft(...args),
}));
vi.mock('../src/wallet/node-transaction-shared', () => ({
  CONFIRMATION_POLL_MS: 1,
  CONFIRMATION_TIMEOUT_MS: 1,
  codedError: (code: string, message: string) => Object.assign(new Error(message), { code }),
  resolveSelectedInputs: async (...args: unknown[]) => {
    mocks.unspentProof.push(args[4]);
    return [{ note: { commitment: SPENT_COMMITMENT } }];
  },
  sendAndFollow: async function* () {},
}));
vi.mock('../src/wallet/node-transfer', () => ({
  assertStepPlan: () => undefined,
  nextPlan: async () => ({ step: 'SPEND', stepsAfterThis: 0, inputs: [] }),
  transferProofResult: (result: unknown) => result,
  transferStatusView: (view: unknown) => view,
  buildAndSignTransferStep: async () => {
    throw new Error('semi-privacy steps are not used here');
  },
}));

const { nodeRelayedTransfer } = await import('../src/wallet/node-transfer-relay');
const { nodeVoucherTransfer } = await import('../src/wallet/node-voucher-transfer');
const { failedState } = await import('../src/wallet/failed-state');
const { isNotePendingSpend, markNotesPendingSpend } = await import('../src/wallet/pending-note-spends');

function relayQuote(expiresAt = Date.now() + 60_000): TransferRelayQuote {
  return {
    quote: {
      quoteId: QUOTE_ID,
      requiredVouchers: '2',
      nodePayoutScriptHex: `5120${'44'.repeat(32)}`,
      nullifiers: QUOTED_NULLIFIERS,
      reveal: { outputs: [{ scriptHex: '51024e73', amountSats: '240' }] },
    } as unknown as TransferRelayQuote['quote'],
    nodeUrl: NODE_URL,
    relayNodeChecked: true,
    expiresAt,
  };
}

const derived = { ownerPk: '123', seed: 'seed' } as unknown as Parameters<typeof nodeRelayedTransfer>[0];

async function runTransfer(relay: TransferRelayQuote) {
  return collect(nodeRelayedTransfer(derived, 'recipient', 25n, relay));
}

async function runVoucherTransfer(relay: TransferRelayQuote) {
  const summary = {
    kind: 'voucher-transfer',
    voucherTransferRecipient: 'recipient',
    voucherTransferCount: 3n,
    voucherTransferPrivacyMode: 'full',
    transferRelayQuote: relay.quote,
    transferRelayNodeUrl: relay.nodeUrl,
    transferRelayExpiresAt: relay.expiresAt,
    voucherTransferRelayCreditsNeeded: 5,
  } as unknown as TransactionSummary;
  return collect(nodeVoucherTransfer(summary));
}

async function collect(generator: AsyncGenerator<TransactionState>) {
  const states: string[] = [];
  try {
    for await (const state of generator) states.push(state.status);
  } catch (error) {
    return { states, error: error as Error & { code?: string; relayRetry?: unknown; cause?: unknown } };
  }
  return { states, error: undefined };
}

function expectQuoteCancelledOnce() {
  expect(mocks.cancel).toHaveBeenCalledTimes(1);
  expect(mocks.cancel).toHaveBeenCalledWith({ nodeUrl: NODE_URL, network: 'regtest', quoteId: QUOTE_ID });
}

beforeEach(() => {
  mocks.inputCredits.value = 10n;
  mocks.cancel.mockResolvedValue(undefined);
  mocks.relayNodeCheck.mockReturnValue({ checked: true });
  mocks.prove.mockResolvedValue({ nullifiers: QUOTED_NULLIFIERS, outputs: [] });
  mocks.buildDraft.mockResolvedValue({ quoteId: QUOTE_ID });
  mocks.submit.mockResolvedValue({ commitTxid: 'aa'.repeat(32), revealTxid: 'bb'.repeat(32) });
  mocks.recordViewKeyIndex.mockResolvedValue(undefined);
  mocks.awaitConfirmation.mockResolvedValue(101);
});

afterEach(() => {
  vi.clearAllMocks();
  mocks.unspentProof.length = 0;
  markNotesPendingSpend([SPENT_COMMITMENT], -60_000); // already lapsed
});

// Whether the transfer's input note is held back from the next transaction (the mocked wait is 1 ms: ask at time 0).
function inputHeldAsPending() {
  return isNotePendingSpend(SPENT_COMMITMENT, 0);
}

describe.each([
  ['TRANSFER', runTransfer],
  ['voucher TRANSFER', runVoucherTransfer],
])('full-privacy %s quote release before submission', (_name, run) => {
  it('cancels the quote when the relay node is no longer valid before proving', async () => {
    mocks.relayNodeCheck.mockImplementation(() => {
      throw Object.assign(new Error('relay node is not valid'), { code: 'RELAY_NODE_NOT_VALID' });
    });
    const { states, error } = await run(relayQuote());
    expect(error?.code).toBe('RELAY_NODE_NOT_VALID');
    expect(error?.relayRetry).toBeUndefined();
    expect(states).toEqual([]);
    expectQuoteCancelledOnce();
    expect(mocks.prove).not.toHaveBeenCalled();
  });

  it('cancels the quote when the notes no longer carry the quoted vouchers', async () => {
    mocks.inputCredits.value = 1n;
    const { error } = await run(relayQuote());
    expect(error?.code).toBe('TRANSFER_VOUCHERS_INSUFFICIENT');
    expectQuoteCancelledOnce();
    expect(mocks.prove).not.toHaveBeenCalled();
  });

  it('cancels the quote when the proof spends other nullifiers than the quote', async () => {
    mocks.prove.mockResolvedValue({ nullifiers: ['111', '333'], outputs: [] });
    const { states, error } = await run(relayQuote());
    expect(states).toEqual(['proving']);
    expect(error?.code).toBe('TRANSFER_NOTES_CHANGED');
    expectQuoteCancelledOnce();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it('cancels the quote when proving fails', async () => {
    mocks.prove.mockRejectedValue(Object.assign(new Error('witness failed'), { code: 'PROOF_FAILED' }));
    const { error } = await run(relayQuote());
    expect(error?.code).toBe('PROOF_FAILED');
    expectQuoteCancelledOnce();
    // Nothing reached the node, so the input note is free for the next transaction.
    expect(inputHeldAsPending()).toBe(false);
  });

  it('leaves an expired quote to the refresh, which releases it', async () => {
    const { error } = await run(relayQuote(Date.now() - 1));
    expect(error?.code).toBe('QUOTE_EXPIRED');
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it('keeps the quote for retry-reveal when the submission fails', async () => {
    mocks.submit.mockRejectedValue(Object.assign(new Error('reveal rejected'), { code: 'RELAY_REVEAL_FAILED' }));
    const { states, error } = await run(relayQuote());
    expect(states).toEqual(['proving']);
    expect(error?.code).toBe('RELAY_REVEAL_FAILED');
    expect(error?.relayRetry).toEqual({ nodeUrl: NODE_URL, quoteId: QUOTE_ID });
    expect(mocks.cancel).not.toHaveBeenCalled();
    // The commit may be out and retry-reveal can finish it: the input note is not offered to another transaction.
    expect(inputHeldAsPending()).toBe(true);
  });

  it('does not hold the input note when the node refused the submission before claiming the quote', async () => {
    mocks.submit.mockRejectedValue(Object.assign(new Error('slow down'), { code: 'RATE_LIMITED' }));
    const { error } = await run(relayQuote());
    expect(error?.code).toBe('RATE_LIMITED');
    expect(error?.relayRetry).toEqual({ nodeUrl: NODE_URL, quoteId: QUOTE_ID });
    expect(inputHeldAsPending()).toBe(false);
  });

  it('does not hold the input note when the node rejects the quote as expired at submission', async () => {
    mocks.submit.mockRejectedValue(Object.assign(new Error('quote expired'), { code: 'QUOTE_EXPIRED' }));
    const { error } = await run(relayQuote());
    expect(error?.code).toBe('QUOTE_EXPIRED');
    expect(error?.relayRetry).toBeUndefined();
    expect(inputHeldAsPending()).toBe(false);
  });

  it('does not cancel a quote after the node returned invalid transaction ids', async () => {
    mocks.submit.mockResolvedValue({ commitTxid: 'not-a-txid', revealTxid: 'bb'.repeat(32) });
    const { error } = await run(relayQuote());
    expect(error?.code).toBe('RELAY_RESPONSE_INVALID');
    expect(mocks.cancel).not.toHaveBeenCalled();
    expect(inputHeldAsPending()).toBe(true);
  });

  it('reports a failed cancellation and keeps the original failure as its cause', async () => {
    const relayNodeFailure = Object.assign(new Error('relay node is not valid'), { code: 'RELAY_NODE_NOT_VALID' });
    mocks.relayNodeCheck.mockImplementation(() => {
      throw relayNodeFailure;
    });
    mocks.cancel.mockRejectedValue(Object.assign(new Error('node unavailable'), { code: 'RELAY_UNAVAILABLE' }));
    const { error } = await run(relayQuote());
    expect(error?.code).toBe('RELAY_UNAVAILABLE');
    expect(error?.cause).toBe(relayNodeFailure);
    expectQuoteCancelledOnce();
  });

  it('reports the original failure when the node already released the quote', async () => {
    mocks.prove.mockRejectedValue(Object.assign(new Error('witness failed'), { code: 'PROOF_FAILED' }));
    mocks.cancel.mockRejectedValue(Object.assign(new Error('quote unavailable'), { code: 'QUOTE_NOT_CANCELLABLE' }));
    const { error } = await run(relayQuote());
    expect(error?.code).toBe('PROOF_FAILED');
    expectQuoteCancelledOnce();
  });

  // Seventeenth review L-3: the confirmed transfer proves its notes unspent on the node that quoted it, and only there.
  it('proves the notes unspent on the quoting node only', async () => {
    await run(relayQuote());
    expect(mocks.unspentProof).toEqual([{ onNode: NODE_URL }]);
  });

  it('says sent, not "not sent", when no confirmation is seen after the node took the transfer', async () => {
    mocks.awaitConfirmation.mockRejectedValue(Object.assign(new Error('node is offline'), { code: 'OFFLINE' }));
    const { states, error } = await run(relayQuote());
    expect(states).toEqual(['proving', 'signed', 'mempool']);
    expect(failedState(error)).toMatchObject({ sent: 'yes', txid: 'bb'.repeat(32),
      reason: { messageKey: 'errors.sentNotConfirmed' } });
    expect(inputHeldAsPending()).toBe(true);
  });

  it('says maybe sent when the node gave no clear answer to the submission', async () => {
    mocks.submit.mockRejectedValue(new TypeError('Failed to fetch'));
    const { error } = await run(relayQuote());
    expect(failedState(error)).toMatchObject({ relayRetry: { quoteId: QUOTE_ID } });
    mocks.submit.mockRejectedValue(Object.assign(new Error('no JSON'), { code: 'RELAY_BAD_RESPONSE' }));
    expect(failedState((await run(relayQuote())).error)).toMatchObject({ sent: 'maybe',
      reason: { messageKey: 'errors.maybeSent' }, relayRetry: { quoteId: QUOTE_ID } });
  });

  it('submits once and cancels nothing on success', async () => {
    const { states, error } = await run(relayQuote());
    expect(error).toBeUndefined();
    expect(states).toEqual(['proving', 'signed', 'mempool', 'confirmed']);
    expect(mocks.submit).toHaveBeenCalledTimes(1);
    expect(mocks.cancel).not.toHaveBeenCalled();
    // Still held once confirmed: a reorg can drop the block and show the note as unspent again.
    expect(inputHeldAsPending()).toBe(true);
  });
});
