import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VNode } from 'preact';
import type { TransactionState, TransactionSummary } from '../src/api/types';
import { getMessage, loadLocale, type Locale } from '../src/i18n';

// A CANCEL of several listings sends one transaction per listing. When a later one fails, the notice names the ones
// already confirmed. The market flow is a stand-in that yields what sendAndFollow yields for each listing.
const mocks = vi.hoisted(() => ({ failsAt: 0, code: '' }));
vi.mock('../src/node/network', () => ({ ACTIVE_NETWORK: 'regtest' }));
vi.mock('../src/wallet/node-wallet', () => ({ getNodeWallet: () => null }));
vi.mock('../src/wallet/node-market-transactions', () => ({
  runNodeMarketTransaction: async function* (): AsyncGenerator<TransactionState> {
    for (let number = 1; number <= 3; number += 1) {
      if (number === mocks.failsAt) throw Object.assign(new Error('refused'), { code: mocks.code });
      const step = { txid: String(number).repeat(64), operationStep: { kind: 'cancel' as const, number, total: 3 } };
      yield { status: 'mempool', ...step };
      yield { status: 'confirmed', height: 100 + number, ...step };
    }
  },
}));

const { runNodeTransaction } = await import('../src/wallet/node-transactions');
const { TransactionStatus } = await import('../src/components/TransactionStatus');
const LOCALES: Locale[] = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'];
const [first, second] = ['1'.repeat(64), '2'.repeat(64)];

async function lastState(failsAt: number) {
  mocks.failsAt = failsAt;
  let last: TransactionState | undefined;
  for await (const state of runNodeTransaction({ kind: 'cancel' } as TransactionSummary)) last = state;
  return last!;
}

beforeEach(() => { mocks.code = 'CANCEL_LOT_TRADING'; });

describe('a CANCEL of several listings that fails part way', () => {
  it('lists the cancellations already confirmed, whatever the reason, and none when the first one fails', async () => {
    expect(await lastState(1)).not.toHaveProperty('cancelled');
    expect(await lastState(2)).toMatchObject({ status: 'failed', cancelled: { txids: [first], total: 3 } });
    mocks.code = 'A_CODE_ADDED_LATER';
    expect(await lastState(3)).toMatchObject({ status: 'failed', cancelled: { txids: [first, second], total: 3 } });
    expect(await lastState(0)).toMatchObject({ status: 'confirmed' });
  });

  it('says so before the reason in all six languages, with the confirmed transaction ids', async () => {
    await Promise.all(LOCALES.map((locale) => loadLocale(locale)));
    const state = await lastState(3);
    for (const locale of LOCALES) {
      const t = (key: string, values: Record<string, string | number> = {}) => Object.entries(values)
        .reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), getMessage(locale, key));
      const view = TransactionStatus({ locale, t, state });
      const nodes = (view.props.children as unknown[]).flat().filter(Boolean) as Array<VNode<Record<string, unknown>>>;
      const opening = t('transaction.failedAfterCancels', { total: 3, done: 2, next: 3 });
      expect(opening).not.toMatch(/[{}]/);
      expect(nodes[2].props.children).toBe(opening);
      expect(nodes.slice(3, 5).map((node) => node.props['data-txid'])).toEqual([first, second]);
      expect(nodes[5].props.children).toBe(t('errors.cancelLotTrading'));
    }
  });
});
