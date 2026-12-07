import { describe, expect, it, vi } from 'vitest';
import type { VNode } from 'preact';
import type { ApiBalance } from '../src/api/types';

// Seventeenth Fable review, hung node: the balance went blank on every refresh, and the transfer page said nothing
// about a scan that was running, failed, or vouched for by one node only, while spends waited.
const build = vi.hoisted(() => ({ urls: ['https://node-1.test', 'https://node-2.test'] as string[] }));
vi.mock('../src/build-mode', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/build-mode')>(),
  get NODE_URLS() { return build.urls; },
}));
vi.mock('../src/api/node-data-source', () => ({ isNodeDataSource: true }));
const { balanceAfterRead } = await import('../src/wallet/use-node-balance');
const { BalanceScanState } = await import('../src/components/BalanceScanNotice');

const balance = (scanRootUnchecked = false) => ({ availableZsat: 5n, scanRootUnchecked }) as unknown as ApiBalance;

describe('the balance a refresh leaves', () => {
  it('keeps the last balance of the same wallet when a read fails, and withholds it while the nodes disagree', () => {
    const first = balanceAfterRead(null, 'a', { value: balance() });
    expect(first).toMatchObject({ value: balance(), failed: false });
    const failed = balanceAfterRead(first, 'a', { error: Object.assign(new Error('timeout'), { code: 'TIMEOUT' }) });
    expect(failed).toMatchObject({ value: balance(), failed: true, disagree: false });
    const disagree = balanceAfterRead(failed, 'a', { error: { code: 'NOTE_ROOT_NOT_AGREED' } });
    expect(disagree).toMatchObject({ value: null, failed: true, disagree: true });
  });

  it('never carries one wallet\'s balance over to another', () => {
    const first = balanceAfterRead(null, 'a', { value: balance() });
    expect(balanceAfterRead(first, 'b', { error: new Error('offline') })).toMatchObject({ address: 'b', value: null });
  });
});

describe('what the transfer and market pages say about the balance read', () => {
  const t = (key: string) => key;
  const say = (state: Parameters<typeof BalanceScanState>[0]['state']) => {
    const node = BalanceScanState({ state, t }) as VNode | null;
    return node === null ? null : ([node.props.children].flat() as unknown[]).filter((part) => part !== ' ').join(' ');
  };
  const read = { balance: null, scanFailed: false, nodesDisagree: false, loading: false };

  it('says the balance is being read, could not be read, or is withheld', () => {
    expect(say({ ...read, loading: true })).toBe('wallet.balanceReading');
    expect(say({ ...read, scanFailed: true })).toBe('errors.noteScanUnavailable');
    expect(say({ ...read, scanFailed: true, nodesDisagree: true })).toBe('errors.nodesDisagree');
  });

  it('says spends wait while one node alone vouches for the balance, in a two-node build only', () => {
    expect(say({ ...read, balance: balance(true) })).toBe('wallet.balanceOneNode wallet.spendsWaitOneNode');
    expect(say({ ...read, balance: balance(false) })).toBeNull();
    build.urls = ['https://node-1.test'];
    expect(say({ ...read, balance: balance(true) })).toBeNull();
  });
});
