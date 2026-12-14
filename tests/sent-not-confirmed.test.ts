import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VNode } from 'preact';
import type { TransactionState } from '../src/api/types';
import { getMessage, loadLocale, type Locale } from '../src/i18n';

// A transaction the node took must never be reported as "not sent": the user would send it again and pay twice. The
// real broadcast (NodeTxBackend), sendAndFollow, failedState and notice run here; the node's answers are stand-ins.
vi.mock('../src/wallet/wallet-browser-loader', () => ({
  loadWalletBrowser: async () => ({ finalize: (psbts: string[]) => psbts.map(() => 'aa') }),
}));
vi.mock('../src/api/node-wallet-balance', () => ({ forgetNodeWalletScan: () => undefined }));

const { NodeApiError } = await import('../src/api/node-client-errors');
const { NodeTxBackend } = await import('../src/wallet/tx-backend');
const { sendAndFollow } = await import('../src/wallet/node-transaction-shared');
const { failedState } = await import('../src/wallet/failed-state');
const { WALLET_ERROR_CODES_WITH_COPY } = await import('../src/wallet/error-message-key');
const { TransactionStatus } = await import('../src/components/TransactionStatus');

const COMMIT = 'c0'.repeat(32);
const REVEAL = 'de'.repeat(32);
const LOCALES: Locale[] = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'];
type Failed = Extract<TransactionState, { status: 'failed' }>;
const node = { relayTransaction: vi.fn(), status: vi.fn(), notesScan: vi.fn() };

// The state the page shows when the commit and reveal are sent and followed, and something fails.
async function failure(afterBroadcast?: () => Promise<void>): Promise<Failed> {
  const backend = new NodeTxBackend({ nodes: [node], network: 'regtest' } as never);
  try {
    for await (const state of sendAndFollow(backend as never, ['commit', 'reveal'], afterBroadcast)) void state;
  } catch (error) {
    return failedState(error) as Failed;
  }
  throw new Error('expected a failure');
}

beforeEach(() => {
  node.relayTransaction.mockReset().mockResolvedValueOnce({ txid: COMMIT }).mockResolvedValueOnce({ txid: REVEAL });
  node.status.mockReset().mockResolvedValue({ height: 100 });
  node.notesScan.mockReset().mockResolvedValue({ blocks: [], height: 100, nextHeight: null });
});

describe('a failure after the node took the transactions', () => {
  // Whatever ends the wait: an answer with its own copy, or a code this site does not know. (The node out of reach
  // does not end it: tx-backend.test.ts.)
  it.each(['NOT_CONFIRMED', 'A_CODE_ADDED_LATER', ...WALLET_ERROR_CODES_WITH_COPY
    .filter((code) => !['NODE_SYNCING'].includes(code))])('says sent, with the transaction id, for %s', async (code) => {
    node.notesScan.mockRejectedValue(new NodeApiError(code, 'the wait ended'));
    const state = await failure();
    expect(state).toMatchObject({ sent: 'yes', txid: REVEAL, reason: { code, messageKey: 'errors.sentNotConfirmed' } });
  });

  it('says sent when the confirmation wait runs out, also with the node out of reach all along', async () => {
    vi.useFakeTimers();
    node.notesScan.mockRejectedValue(new NodeApiError('OFFLINE', 'node is offline'));
    try {
      const result = failure();
      await vi.advanceTimersByTimeAsync(3 * 60 * 60_000 + 20_000);
      expect(await result).toMatchObject({ sent: 'yes', txid: REVEAL,
        reason: { code: 'NOT_CONFIRMED', messageKey: 'errors.sentNotConfirmed' } });
    } finally {
      vi.useRealTimers();
    }
  });

  it('says sent when the first read after the broadcast, or storing a key index, fails', async () => {
    node.status.mockRejectedValue(new NodeApiError('INVALID_RESPONSE', 'bad status answer', 200));
    expect(await failure()).toMatchObject({ sent: 'yes', txid: REVEAL });
    node.relayTransaction.mockReset().mockResolvedValueOnce({ txid: COMMIT }).mockResolvedValueOnce({ txid: REVEAL });
    expect(await failure(async () => { throw new Error('storage quota exceeded'); }))
      .toMatchObject({ sent: 'yes', txid: REVEAL, reason: { messageKey: 'errors.sentNotConfirmed' } });
  });
});

describe('a failure during the broadcast', () => {
  it('says it may have been sent, with the commit, when the node took the commit and refused the reveal', async () => {
    node.relayTransaction.mockReset().mockResolvedValueOnce({ txid: COMMIT })
      .mockRejectedValueOnce(new NodeApiError('UPGRADE_QUIET_PERIOD', 'paused', 503));
    expect(await failure()).toMatchObject({ sent: 'partly', txid: COMMIT,
      reason: { code: 'UPGRADE_QUIET_PERIOD', messageKey: 'errors.maybeSent' } });
    node.relayTransaction.mockReset().mockResolvedValueOnce({ txid: COMMIT })
      .mockRejectedValueOnce(new NodeApiError('RELAY_REJECTED', 'refused', 422));
    expect(await failure()).toMatchObject({ sent: 'partly', txid: COMMIT });
  });

  it('says it may have been sent when the node gave no answer to the commit', async () => {
    node.relayTransaction.mockReset().mockRejectedValue(new NodeApiError('TIMEOUT', 'node request timed out'));
    const state = await failure();
    expect(state).toMatchObject({ sent: 'maybe', reason: { code: 'TIMEOUT', messageKey: 'errors.maybeSent' } });
    expect(state.txid).toBeUndefined();
  });

  it('still says not sent when the node refused the commit, and keeps a refusal that has its own copy', async () => {
    node.relayTransaction.mockReset().mockRejectedValue(new NodeApiError('RELAY_REJECTED', 'refused', 422));
    const refused = await failure();
    expect(refused.reason.messageKey).toBe('errors.transactionNotSent');
    expect(refused.sent).toBeUndefined();
    node.relayTransaction.mockReset().mockRejectedValue(new NodeApiError('NODE_SYNCING', 'syncing', 503));
    const syncing = await failure();
    expect(syncing.reason.messageKey).toBe('errors.relayNodeSyncing');
    expect(syncing.sent).toBeUndefined();
  });
});

describe('the notice', () => {
  it('says sent, not to send again and how to check, and never "failed", in all six languages', async () => {
    await Promise.all(LOCALES.map((locale) => loadLocale(locale)));
    for (const locale of LOCALES) {
      const t = (key: string) => getMessage(locale, key);
      for (const [sent, key] of [['yes', 'sentNotConfirmed'], ['maybe', 'maybeSent']] as const) {
        const view = TransactionStatus({ locale, t, failedStep: 'mempool', state: { status: 'failed', sent, txid: REVEAL,
          reason: { code: 'OFFLINE', messageKey: `errors.${key}`, detail: 'node is offline' } } });
        const nodes = (view.props.children as Array<VNode<Record<string, unknown>>>).filter(Boolean);
        expect(nodes[1].props.children).toBe(t(`transaction.${key}`));
        expect(nodes[2].props.children).toBe(t(`errors.${key}`));
        expect(nodes[3].props['data-txid']).toBe(REVEAL);
        const steps = (nodes[0].props.children as Array<VNode<{ class: string }> | VNode<{ class: string }>[]>).flat();
        expect(steps.map((step) => step.props.class)).toEqual(['complete', 'complete', 'waiting']);
        // The heading is not repeated as a step, and neither "Confirmed" nor the node's own words are there.
        expect(steps[2].props.children).toBe(t('transaction.awaitingConfirmation'));
        expect(JSON.stringify(steps)).not.toContain(t(`transaction.${key}`));
        expect(nodes).toHaveLength(4);
      }
    }
    expect(getMessage('zh-CN', 'errors.sentNotConfirmed')).toContain('请先不要重新发送');
    expect(getMessage('en', 'errors.sentNotConfirmed')).toContain('Do not send it again');
  });
});
