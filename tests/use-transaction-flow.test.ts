import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransactionState, TransactionSummary } from '../src/api/types';
import type { TransferRelayQuote } from '../src/wallet/node-transfer-relay';

// The confirmation dialog's transaction flow (use-transaction-flow.ts) for a full-privacy TRANSFER: a quoted transfer
// confirmed and sent, a failure before submission that cancels the quote, a failure after submission that keeps the
// quote for relayRetry, and the user closing the dialog. The quote release rules are the production ones
// (relay-quote-lifecycle.ts); only the node calls and the transaction builder are doubles.
const NODE_URL = 'https://relay-node.example/';
const FIRST_QUOTE_ID = 'quote-first-0001';
const SECOND_QUOTE_ID = 'quote-second-0002';
const RECIPIENT = 'zsat-recipient-fixture';
const AMOUNT_ATOMIC = 250_000n;
const NOW_MS = 1_800_000_000_000;
const QUOTE_TTL_MS = 120_000;
const COMMIT_TXID = 'aa'.repeat(32);
const REVEAL_TXID = 'bb'.repeat(32);
const CONFIRMATION_HEIGHT = 812;
// Short confirmation polling for the retry path, in place of the production hours-long timeout.
const confirmationTiming = vi.hoisted(() => ({ timeoutMs: 50, pollMs: 1 }));

// A minimal preact/hooks: state and refs live in slots in call order, and render() runs the hook again so its
// callbacks see the state the previous call left, as a component re-render would.
const hooks = vi.hoisted(() => {
  const slots: unknown[] = [];
  const setters: Array<(next: unknown) => void> = [];
  const valuesSet = new Map<unknown, unknown[]>();
  let cursor = 0;
  return {
    slots,
    setters,
    valuesSet,
    beginRender: () => { cursor = 0; },
    nextSlot: () => cursor++,
    reset: () => {
      slots.length = 0;
      setters.length = 0;
      valuesSet.clear();
      cursor = 0;
    },
  };
});

vi.mock('preact/hooks', () => ({
  useState: (initial: unknown) => {
    const slot = hooks.nextSlot();
    if (slot >= hooks.slots.length) {
      hooks.slots[slot] = initial;
      const setter = (next: unknown) => {
        const value = typeof next === 'function' ? (next as (current: unknown) => unknown)(hooks.slots[slot]) : next;
        hooks.slots[slot] = value;
        hooks.valuesSet.get(setter)?.push(value);
      };
      hooks.setters[slot] = setter;
      hooks.valuesSet.set(setter, []);
    }
    return [hooks.slots[slot], hooks.setters[slot]];
  },
  useRef: (initial: unknown) => {
    const slot = hooks.nextSlot();
    if (slot >= hooks.slots.length) hooks.slots[slot] = { current: initial };
    return hooks.slots[slot];
  },
}));

const doubles = vi.hoisted(() => ({
  transfer: vi.fn(),
  buy: vi.fn(),
  getVoucherCount: vi.fn(),
  cancel: vi.fn(),
  prepareQuote: vi.fn(),
  retryReveal: vi.fn(),
  awaitConfirmation: vi.fn(),
  refreshSnapshot: vi.fn(),
}));

vi.mock('../src/api', () => ({
  activeApi: {
    transfer: (summary: TransactionSummary) => doubles.transfer(summary),
    buy: (summary: TransactionSummary) => doubles.buy(summary),
    getVoucherCount: () => doubles.getVoucherCount(),
  },
}));
vi.mock('../src/api/relay-cancel-quote', () => ({
  cancelUnusedRelayQuote: (...args: unknown[]) => doubles.cancel(...args),
}));
vi.mock('../src/node/network', () => ({ ACTIVE_NETWORK: 'regtest' }));
vi.mock('../src/wallet/node-transfer-relay', () => ({
  prepareNodeFullTransferQuote: (...args: unknown[]) => doubles.prepareQuote(...args),
}));
vi.mock('../src/api/relay-retry-reveal', () => ({
  retryRelayReveal: (...args: unknown[]) => doubles.retryReveal(...args),
}));
vi.mock('../src/wallet/node-tx-backend', () => ({
  nodeTxBackend: async () => ({ awaitConfirmation: (...args: unknown[]) => doubles.awaitConfirmation(...args) }),
}));
vi.mock('../src/wallet/node-transaction-shared', () => ({
  CONFIRMATION_TIMEOUT_MS: confirmationTiming.timeoutMs,
  CONFIRMATION_POLL_MS: confirmationTiming.pollMs,
}));

import { beforeSubmitOrCancel } from '../src/wallet/relay-quote-lifecycle';
import { useTransactionFlow } from '../src/wallet/use-transaction-flow';

function render(feeRateSatPerVb?: number) {
  hooks.beginRender();
  return useTransactionFlow(doubles.refreshSnapshot, feeRateSatPerVb);
}

type Flow = ReturnType<typeof render>;

function transactionStatesSet(flow: Flow): unknown[] {
  return hooks.valuesSet.get(flow.setTransactionState) ?? [];
}

function relayQuote(quoteId: string, requiredVouchers: string): TransactionSummary['transferRelayQuote'] {
  return { quoteId, requiredVouchers } as unknown as TransactionSummary['transferRelayQuote'];
}

function quotedTransfer(quoteId = FIRST_QUOTE_ID, expiresAt = NOW_MS + QUOTE_TTL_MS): TransactionSummary {
  return {
    kind: 'transfer',
    outputs: [],
    networkFeeSats: null,
    burnSats: 0n,
    transferRecipient: RECIPIENT,
    transferAmountAtomic: AMOUNT_ATOMIC,
    transferPrivacyMode: 'full',
    transferRelayQuote: relayQuote(quoteId, '3'),
    transferRelayNodeUrl: NODE_URL,
    transferRelayNodeChecked: true,
    transferRelayExpiresAt: expiresAt,
    transferVoucherDebit: 3n,
    voucherDebitCount: 3n,
    networkFeePayer: 'node',
  };
}

function cancelCall(quoteId: string) {
  return [{ nodeUrl: NODE_URL, network: 'regtest', quoteId }];
}

function coded(code: string): Error & { code: string } {
  return Object.assign(new Error(code), { code });
}

const SIGNED: TransactionState = { status: 'signed', txid: COMMIT_TXID };
const MEMPOOL: TransactionState = { status: 'mempool', txid: REVEAL_TXID };
const CONFIRMED: TransactionState = { status: 'confirmed', txid: REVEAL_TXID, height: CONFIRMATION_HEIGHT };

async function* sentAndConfirmed(): AsyncGenerator<TransactionState> {
  yield { status: 'proving' };
  yield SIGNED;
  yield MEMPOOL;
  yield CONFIRMED;
}

// Opens the confirmation dialog for a quoted transfer and returns the re-rendered flow.
function requestQuotedTransfer(summary: TransactionSummary, onConfirmed?: () => void): Flow {
  render().requestTransaction(summary, onConfirmed);
  return render();
}

beforeEach(() => {
  hooks.reset();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW_MS);
  doubles.cancel.mockResolvedValue(undefined);
  doubles.getVoucherCount.mockResolvedValue(9n);
  doubles.refreshSnapshot.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useTransactionFlow: quote, confirm, submit', () => {
  it('sends the quoted transfer once, follows it to confirmation and leaves the quote with the node', async () => {
    const summary = quotedTransfer();
    const onConfirmed = vi.fn();
    doubles.transfer.mockImplementation(sentAndConfirmed);

    const dialog = requestQuotedTransfer(summary, onConfirmed);
    expect(dialog.pendingTransaction).toEqual({ summary, onConfirmed });
    await dialog.startTransaction();
    const after = render();

    expect(doubles.transfer).toHaveBeenCalledTimes(1);
    expect(doubles.transfer).toHaveBeenCalledWith(summary);
    expect(transactionStatesSet(after)).toEqual([null, { status: 'proving' }, SIGNED, MEMPOOL, CONFIRMED]);
    expect(after.pendingTransaction).toBeNull();
    expect(after.transactionState).toEqual(CONFIRMED);
    expect(doubles.refreshSnapshot).toHaveBeenCalledTimes(1);
    expect(onConfirmed).toHaveBeenCalledTimes(1);
    expect(doubles.cancel).not.toHaveBeenCalled();
    expect(await after.cancelPendingTransaction()).toBe(true);
    expect(doubles.cancel).not.toHaveBeenCalled();
  });

  it('sends the fee rate of the confirmation, and reads the snapshot again when the rate rose since', async () => {
    const failure: TransactionState = { status: 'failed', reason: { code: 'NETWORK_FEE_CHANGED', messageKey: 'm' } };
    doubles.transfer.mockImplementation(async function* () { yield failure; });
    render(7).requestTransaction(quotedTransfer());
    await render(30).startTransaction();
    expect(doubles.transfer).toHaveBeenCalledWith(expect.objectContaining({ confirmedFeeRateSatPerVb: 7 }));
    expect(render().transactionState).toEqual(failure);
    expect(doubles.refreshSnapshot).toHaveBeenCalledTimes(1);
  });
});

describe('useTransactionFlow: failure before submission', () => {
  it('shows the failure and the quote is cancelled exactly once', async () => {
    const summary = quotedTransfer();
    const onConfirmed = vi.fn();
    // As nodeFullTransfer does: proving runs inside beforeSubmitOrCancel, and the thrown error becomes a failed state.
    doubles.transfer.mockImplementation(async function* (sent: TransactionSummary) {
      yield { status: 'proving' };
      try {
        await beforeSubmitOrCancel(sent.transferRelayQuote!.quoteId, sent.transferRelayNodeUrl!, async () => {
          throw coded('PROOF_ARTIFACT_MISMATCH');
        });
      } catch (error) {
        yield { status: 'failed',
          reason: { code: (error as { code: string }).code, messageKey: 'errors.proofArtifactMismatch' } };
      }
    });

    await requestQuotedTransfer(summary, onConfirmed).startTransaction();
    const after = render();

    expect(doubles.cancel.mock.calls).toEqual([cancelCall(FIRST_QUOTE_ID)]);
    expect(after.transactionState).toEqual({ status: 'failed',
      reason: { code: 'PROOF_ARTIFACT_MISMATCH', messageKey: 'errors.proofArtifactMismatch' } });
    expect(after.pendingTransaction).toBeNull();
    expect(doubles.refreshSnapshot).not.toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled();
    expect(await after.cancelPendingTransaction()).toBe(true);
    expect(doubles.cancel).toHaveBeenCalledTimes(1);
  });

  it('on QUOTE_EXPIRED from the node releases the old quote and keeps the dialog open with a new one', async () => {
    const summary = quotedTransfer();
    doubles.transfer.mockImplementationOnce(async function* () {
      yield { status: 'failed', reason: { code: 'QUOTE_EXPIRED', messageKey: 'errors.relayQuoteExpired' } };
    });
    // The node already dropped the quote; its answer to the release is tolerated (nodeReleased).
    doubles.cancel.mockRejectedValueOnce(coded('QUOTE_NOT_CANCELLABLE'));
    const fresh: TransferRelayQuote = {
      quote: relayQuote(SECOND_QUOTE_ID, '4')!,
      nodeUrl: NODE_URL,
      relayNodeChecked: true,
      expiresAt: NOW_MS + QUOTE_TTL_MS,
    };
    doubles.prepareQuote.mockResolvedValue(fresh);

    await requestQuotedTransfer(summary).startTransaction();
    const requoted = render();

    expect(doubles.cancel.mock.calls).toEqual([cancelCall(FIRST_QUOTE_ID)]);
    expect(doubles.prepareQuote).toHaveBeenCalledWith(RECIPIENT, AMOUNT_ATOMIC);
    expect(requoted.transactionState).toBeNull();
    expect(requoted.pendingTransaction?.summary).toEqual({
      ...summary,
      transferRelayQuote: fresh.quote,
      transferRelayExpiresAt: NOW_MS + QUOTE_TTL_MS,
      transferRelayCreditsNeeded: undefined,
      transferVoucherDebit: 4n,
      voucherDebitCount: 4n,
      transferVoucherAvailable: 9n,
    });

    doubles.transfer.mockImplementationOnce(sentAndConfirmed);
    await requoted.startTransaction();

    expect(doubles.transfer).toHaveBeenCalledTimes(2);
    expect(doubles.transfer.mock.calls[1][0].transferRelayQuote.quoteId).toBe(SECOND_QUOTE_ID);
    expect(render().transactionState).toEqual(CONFIRMED);
    expect(doubles.cancel).toHaveBeenCalledTimes(1);
  });

  it('refreshes a locally expired quote only once, then asks the holder to submit again', async () => {
    const summary = quotedTransfer(FIRST_QUOTE_ID, NOW_MS - 1);
    doubles.prepareQuote.mockResolvedValue({
      quote: relayQuote(SECOND_QUOTE_ID, '3')!, nodeUrl: NODE_URL, relayNodeChecked: true, expiresAt: NOW_MS + 1_000,
    } satisfies TransferRelayQuote);

    await requestQuotedTransfer(summary).startTransaction();
    vi.setSystemTime(NOW_MS + 2_000);
    await render().startTransaction();
    const after = render();

    expect(doubles.transfer).not.toHaveBeenCalled();
    expect(doubles.prepareQuote).toHaveBeenCalledTimes(1);
    expect(doubles.cancel.mock.calls).toEqual([cancelCall(FIRST_QUOTE_ID)]);
    expect(after.pendingTransaction).toBeNull();
    expect(after.transactionState).toEqual({ status: 'failed',
      reason: { code: 'QUOTE_EXPIRED', messageKey: 'errors.relayQuoteExpiredAgain' } });
  });
});

describe('useTransactionFlow: failure after submission', () => {
  const SUBMIT_FAILED: TransactionState = {
    status: 'failed',
    reason: { code: 'RELAY_SUBMIT_FAILED', messageKey: 'errors.relaySubmitFailed' },
    relayRetry: { nodeUrl: NODE_URL, quoteId: FIRST_QUOTE_ID },
  };

  async function submitThenFail(): Promise<Flow> {
    doubles.transfer.mockImplementation(async function* () {
      yield { status: 'proving' };
      yield SUBMIT_FAILED;
    });
    await requestQuotedTransfer(quotedTransfer()).startTransaction();
    return render();
  }

  it('keeps the quote for relayRetry and does not cancel it, also when the dialog is closed', async () => {
    const after = await submitThenFail();

    expect(after.transactionState).toEqual(SUBMIT_FAILED);
    expect(after.pendingTransaction).toBeNull();
    expect(await after.cancelPendingTransaction()).toBe(true);
    expect(doubles.cancel).not.toHaveBeenCalled();
  });

  it('retries the reveal with the kept quote and follows it to confirmation', async () => {
    doubles.retryReveal.mockResolvedValue({ commitTxid: COMMIT_TXID, revealTxid: REVEAL_TXID });
    doubles.awaitConfirmation.mockResolvedValue(CONFIRMATION_HEIGHT);
    const failed = await submitThenFail();
    const statesBeforeRetry = transactionStatesSet(failed).length;

    await failed.retryReveal();
    const after = render();

    expect(doubles.retryReveal).toHaveBeenCalledWith(
      { nodeUrl: NODE_URL, quoteId: FIRST_QUOTE_ID, network: 'regtest' });
    expect(doubles.awaitConfirmation).toHaveBeenCalledWith(REVEAL_TXID,
      { timeoutMs: confirmationTiming.timeoutMs, pollMs: confirmationTiming.pollMs });
    expect(transactionStatesSet(after).slice(statesBeforeRetry)).toEqual([SIGNED, MEMPOOL, CONFIRMED]);
    expect(doubles.refreshSnapshot).toHaveBeenCalledTimes(1);
    expect(doubles.cancel).not.toHaveBeenCalled();
  });

  it('says sent, and offers no second retry, when the retried reveal is out but no confirmation is seen', async () => {
    doubles.retryReveal.mockResolvedValue({ commitTxid: COMMIT_TXID, revealTxid: REVEAL_TXID });
    doubles.awaitConfirmation.mockRejectedValue(coded('OFFLINE'));
    const failed = await submitThenFail();
    await failed.retryReveal();
    expect(render().transactionState).toEqual({ status: 'failed', sent: 'yes', txid: REVEAL_TXID,
      reason: { code: 'OFFLINE', messageKey: 'errors.sentNotConfirmed' } });
  });

  it('a failed retry keeps relayRetry so the holder can try again', async () => {
    doubles.retryReveal.mockRejectedValue(new Error('network down'));
    const failed = await submitThenFail();

    await failed.retryReveal();

    expect(render().transactionState).toEqual({ status: 'failed',
      reason: { code: 'RELAY_RETRY_FAILED', messageKey: 'errors.relayRetryFailed' },
      relayRetry: { nodeUrl: NODE_URL, quoteId: FIRST_QUOTE_ID } });
    expect(doubles.cancel).not.toHaveBeenCalled();
  });
});

describe('useTransactionFlow: a BUY that fails after the mempool', () => {
  it.each([[{ sent: 'yes' as const, txid: REVEAL_TXID }, REVEAL_TXID], [{}, null]])(
    'keeps its lots marked as trading only when it was sent (%j)', async (mark, lotsHeldBy) => {
      doubles.buy.mockImplementation(async function* () {
        yield MEMPOOL;
        yield { status: 'failed', reason: { code: 'OFFLINE', messageKey: 'errors.sentNotConfirmed' }, ...mark };
      });
      render().requestTransaction({ kind: 'buy', outputs: [], networkFeeSats: null, burnSats: 0n });
      await render().startTransaction();
      expect(render().localBuyTxid).toBe(lotsHeldBy);
    });
});

describe('useTransactionFlow: the user closes the dialog', () => {
  it('cancels the quote, closes the dialog and sends nothing', async () => {
    const dialog = requestQuotedTransfer(quotedTransfer());

    expect(await dialog.cancelPendingTransaction()).toBe(true);
    const after = render();
    await after.startTransaction();

    expect(doubles.cancel.mock.calls).toEqual([cancelCall(FIRST_QUOTE_ID)]);
    expect(after.pendingTransaction).toBeNull();
    expect(after.transactionState).toBeNull();
    expect(doubles.transfer).not.toHaveBeenCalled();
  });

  it('keeps a live quote dialog open after the first failed release and closes on the second', async () => {
    doubles.cancel.mockRejectedValueOnce(coded('QUOTE_IN_PROGRESS'));
    const summary = quotedTransfer();
    const dialog = requestQuotedTransfer(summary);

    expect(await dialog.cancelPendingTransaction()).toBe(false);
    const stillOpen = render();
    expect(stillOpen.pendingTransaction?.summary).toEqual(summary);
    expect(stillOpen.transactionState).toEqual({ status: 'failed',
      reason: { code: 'QUOTE_IN_PROGRESS', messageKey: 'errors.relayQuoteInProgress' } });

    doubles.cancel.mockRejectedValueOnce(coded('QUOTE_IN_PROGRESS'));
    expect(await stillOpen.cancelPendingTransaction()).toBe(true);
    expect(render().pendingTransaction).toBeNull();
    expect(doubles.cancel.mock.calls).toEqual([cancelCall(FIRST_QUOTE_ID), cancelCall(FIRST_QUOTE_ID)]);
  });

  it('releases a quote that arrives after the dialog was closed during a refresh', async () => {
    let deliverQuote: (quote: TransferRelayQuote) => void = () => {};
    doubles.prepareQuote.mockReturnValue(new Promise<TransferRelayQuote>((resolve) => { deliverQuote = resolve; }));
    const dialog = requestQuotedTransfer(quotedTransfer(FIRST_QUOTE_ID, NOW_MS - 1));

    const refreshing = dialog.startTransaction();
    await vi.waitFor(() => expect(doubles.prepareQuote).toHaveBeenCalledTimes(1));
    expect(await render().cancelPendingTransaction()).toBe(true);
    deliverQuote({ quote: relayQuote(SECOND_QUOTE_ID, '3')!, nodeUrl: NODE_URL, relayNodeChecked: true,
      expiresAt: NOW_MS + QUOTE_TTL_MS });
    await refreshing;
    const after = render();

    expect(doubles.cancel.mock.calls).toEqual([
      cancelCall(FIRST_QUOTE_ID), cancelCall(FIRST_QUOTE_ID), cancelCall(SECOND_QUOTE_ID),
    ]);
    expect(after.pendingTransaction).toBeNull();
    expect(doubles.transfer).not.toHaveBeenCalled();
  });
});
