import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScannedNote } from '../src/wallet/scan-cursor';

// A full-privacy voucher transfer sends the nullifiers of the notes it selected to the relay node with the quote
// request. The first selection must already cover the relay fee, or the node sees the nullifier of a note that is
// then not spent, and can link it to the note that is (review of the unreviewed commits, F1).
const NODE_URL = 'https://node.example/';

const mocks = vi.hoisted(() => ({
  notes: [] as Array<Record<string, unknown>>,
  feeRateSatPerVb: 2,
  estimatedDebit: 1n as bigint | null,
  quotedDebit: '1',
  quotedNullifiers: [] as string[][],
  cancelled: [] as string[],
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
  // Names the storage slot of the pending-spend tags; these tests run without browser storage.
  walletStorageKey: async (prefix: string, network: string) => `${prefix}:${network}:test-wallet`,
  getUsedViewKeyIndexes: async () => [0, 1, 2],
  recordUsedViewKeyIndex: async () => undefined,
}));
vi.mock('../src/wallet/node-tx-backend', async () => (await import('./helpers/node-write-backend')).withWriteBackend({
  nodeTxBackend: async () => ({
    statusView: async () => ({ proofKeys: { transfer: {} } }),
    feeRate: async () => ({ feeRateSatPerVb: mocks.feeRateSatPerVb, estimated: true }),
  }),
}));
vi.mock('../src/wallet/privacy-payment-mode', () => ({
  getRequiredVouchers: () => mocks.estimatedDebit,
}));
vi.mock('../src/wallet/node-transfer-relay', () => ({
  checkQuoteRelayNode: async () => ({ checked: true }),
}));
vi.mock('../src/wallet/relay-quote-state', () => ({
  relayQuoteExpired: () => false,
  validateTransferRelayQuote: () => undefined,
}));
vi.mock('../src/wallet/node-transfer', () => ({
  transferProofResult: (result: unknown) => result,
  transferStatusView: (view: unknown) => view,
  buildAndSignTransferStep: async () => {
    throw new Error('semi-privacy steps are not used here');
  },
}));
vi.mock('../src/wallet/proof-sources', () => ({ proofBytes: async () => new Uint8Array(1) }));
vi.mock('../src/api/relay-cancel-quote', () => ({
  cancelUnusedRelayQuote: async ({ quoteId }: { quoteId: string }) => {
    mocks.cancelled.push(quoteId);
  },
}));
vi.mock('../src/wallet/node-transaction-shared', () => ({
  CONFIRMATION_POLL_MS: 1,
  CONFIRMATION_TIMEOUT_MS: 1,
  codedError: (code: string, message: string) => Object.assign(new Error(message), { code }),
  // Every scanned note is the wallet's own; the spend secret is not part of this test.
  resolveSelectedInputs: async (selected: ScannedNote[]) => selected.map((note) => ({ note, spendSecret: 's' })),
  sendAndFollow: async function* () {},
}));
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: async () => ({
    createWalletNoteTree: () => ({}),
    // The nullifier of a note stands in as "nf:<commitment>".
    createTransferProofInBrowser: async ({ inputs }: { inputs: Array<{ note: ScannedNote }> }) => ({
      nullifiers: inputs.map((input) => `nf:${input.note.commitment}`),
      outputs: [{ scriptHex: '51024e73', amountSats: '240' }],
    }),
    requestRelayQuote: async ({ nullifiers }: { nullifiers: string[] }) => {
      mocks.quotedNullifiers.push(nullifiers);
      return { quoteId: `quote-${mocks.quotedNullifiers.length}`, requiredVouchers: mocks.quotedDebit, nullifiers };
    },
    RELAY_QUOTE_TTL_MILLISECONDS: 120_000,
  }),
}));

const { prepareNodeVoucherTransferQuote } = await import('../src/wallet/node-voucher-transfer');

function voucherNote(commitment: string, credits: number): Record<string, unknown> {
  return { commitment, credits: String(credits), spent: false, ownerPk: '123' };
}

beforeEach(() => {
  mocks.notes = [voucherNote('aa03', 3), voucherNote('bb64', 100)];
  mocks.estimatedDebit = 1n;
  mocks.quotedDebit = '1';
  mocks.quotedNullifiers = [];
  mocks.cancelled = [];
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('full-privacy voucher quote: which notes the node learns about', () => {
  it('selects for the transfer plus the estimated fee, so only the spent note is quoted', async () => {
    const relay = await prepareNodeVoucherTransferQuote('recipient', 3n);
    // 3 to send + 1 fee: the 3-voucher note cannot pay it, so the 100-voucher note is selected at once.
    expect(mocks.quotedNullifiers).toEqual([['nf:bb64']]);
    expect(mocks.cancelled).toEqual([]);
    expect(relay.creditsNeeded).toBe(4);
    expect(relay.quote.quoteId).toBe('quote-1');
  });

  it('uses the exact note when it covers the transfer and the fee', async () => {
    mocks.notes = [voucherNote('aa04', 4), voucherNote('bb64', 100)];
    const relay = await prepareNodeVoucherTransferQuote('recipient', 3n);
    expect(mocks.quotedNullifiers).toEqual([['nf:aa04']]);
    expect(relay.creditsNeeded).toBe(4);
  });

  it('quotes again, cancelling the first quote, only when the node asks for more than the estimate', async () => {
    mocks.notes = [voucherNote('aa04', 4), voucherNote('bb64', 100)];
    mocks.quotedDebit = '2';
    const relay = await prepareNodeVoucherTransferQuote('recipient', 3n);
    expect(mocks.quotedNullifiers).toEqual([['nf:aa04'], ['nf:bb64']]);
    expect(mocks.cancelled).toEqual(['quote-1']);
    expect(relay.creditsNeeded).toBe(5);
  });

  it('falls back to the transfer alone when the wallet holds less than the estimate', async () => {
    // Estimate 2, wallet holds exactly 3 + 1, and the node asks for 1: the transfer must still go through.
    mocks.notes = [voucherNote('aa04', 4)];
    mocks.estimatedDebit = 2n;
    const relay = await prepareNodeVoucherTransferQuote('recipient', 3n);
    expect(mocks.quotedNullifiers).toEqual([['nf:aa04']]);
    expect(relay.creditsNeeded).toBe(3);
  });

  it('reports insufficient vouchers when the notes cannot cover the quoted fee', async () => {
    mocks.notes = [voucherNote('aa03', 3)];
    await expect(prepareNodeVoucherTransferQuote('recipient', 3n))
      .rejects.toMatchObject({ code: 'TRANSFER_VOUCHERS_INSUFFICIENT' });
    // The one quote that was issued is cancelled before the failure is reported.
    expect(mocks.cancelled).toEqual(['quote-1']);
  });

  it('selects for the transfer alone when no fee estimate is available', async () => {
    mocks.estimatedDebit = null;
    await prepareNodeVoucherTransferQuote('recipient', 3n);
    expect(mocks.quotedNullifiers[0]).toEqual(['nf:aa03']);
  });
});
