import { describe, expect, it, vi } from 'vitest';
import type { ApiBalance } from '../src/api/types';

// M13 on 8ff9221 (12-01): with a hanging node, each 15 s refresh put the account panel back to its skeleton, so the
// panel showed no balance for minutes. A refresh now keeps the last balance of the same wallet.
vi.mock('../src/api/node-data-source', () => ({ isNodeDataSource: true }));
const { accountBalanceSkeleton } = await import('../src/components/WalletAccountControl');
const { KEPT_BALANCE_MS, balanceAfterRead } = await import('../src/wallet/use-node-balance');
const { BalanceReadFailure } = await import('../src/components/BalanceReadFailure');

const balance = { availableZsat: 7n } as unknown as ApiBalance;

describe('the account panel balance across refreshes', () => {
  it('shows the skeleton only while this wallet has no balance yet', () => {
    expect(accountBalanceSkeleton(true, null)).toBe(true);
    expect(accountBalanceSkeleton(true, balance)).toBe(false);
    expect(accountBalanceSkeleton(false, null)).toBe(false);
  });

  it('keeps the last balance when a refresh fails, withholds it when the nodes disagree, and not across wallets', () => {
    const shown = balanceAfterRead(null, 'bc1-a', { value: balance });
    expect(balanceAfterRead(shown, 'bc1-a', { error: { code: 'TIMEOUT' } }).value).toBe(balance);
    expect(balanceAfterRead(shown, 'bc1-a', { error: { code: 'NOTE_ROOT_NOT_AGREED' } }).value).toBeNull();
    expect(balanceAfterRead(shown, 'bc1-b', { error: { code: 'TIMEOUT' } }).value).toBeNull();
  });

  // Nineteenth review L-2: the old balance stayed for as long as the reads kept failing.
  it('keeps it for KEPT_BALANCE_MS after the read that gave it, however many reads fail, then withholds it', () => {
    const shown = balanceAfterRead(null, 'bc1-a', { value: balance }, 1_000);
    const timeout = { error: { code: 'TIMEOUT' } };
    const failedOnce = balanceAfterRead(shown, 'bc1-a', timeout, 1_000 + KEPT_BALANCE_MS - 1);
    expect(failedOnce).toMatchObject({ value: balance, failed: true });
    const expired = balanceAfterRead(failedOnce, 'bc1-a', timeout, 1_000 + KEPT_BALANCE_MS);
    expect(expired).toMatchObject({ value: null, failed: true });
    expect(balanceAfterRead(expired, 'bc1-a', timeout, 1_000 + 2 * KEPT_BALANCE_MS).value).toBeNull();
    expect(balanceAfterRead(expired, 'bc1-a', { value: balance }, 1_000 + 2 * KEPT_BALANCE_MS).value).toBe(balance);
  });

  it('says on the other pages that the balance could not be read, or is withheld while the nodes disagree', () => {
    const t = (key: string) => key;
    const say = (scanFailed: boolean, nodesDisagree: boolean) =>
      (BalanceReadFailure({ state: { scanFailed, nodesDisagree }, t }) as { props: { children: unknown } } | null)
        ?.props.children ?? null;
    expect(say(false, false)).toBeNull();
    expect(say(true, false)).toBe('errors.noteScanUnavailable');
    expect(say(true, true)).toBe('errors.nodesDisagree');
  });
});
