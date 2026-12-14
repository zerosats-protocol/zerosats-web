import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentChildren, VNode } from 'preact';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/consensus/params';
import type { TransactionSummary } from '../src/api/types';
import { mockSnapshots } from '../src/api/mock-snapshots';
import { TransactionSummaryDialog } from '../src/components/TransactionSummaryDialog';
import { loadLocale, translateMessage } from '../src/i18n';
import { atomicZsat } from '../src/market/atomic-zsat';
import { createCancelSummary, createListingSummary } from '../src/market/transaction-summaries';
import { ClaimPage } from '../src/pages/ClaimPage';
import { unstakeReturnOutputs } from '../src/pages/node-page-form';
import { replaceDemoLedger, resetDemoLedger } from '../src/wallet/claim-ledger';
import { createNodeTransferSummary } from '../src/wallet/node-transaction-summary';

// The components run as plain functions: state keeps its first value and effects do not run. The claim page's loading
// flag is the only state that starts as true, and it starts as loaded here.
vi.mock('preact/hooks', async (original) => ({
  ...await original<typeof import('preact/hooks')>(),
  useState: (initial: unknown) => [typeof initial === 'function' ? initial() : initial === true ? false : initial, () => {}],
  useEffect: () => {},
  useRef: (current: unknown) => ({ current }),
}));
vi.mock('../src/fees/p2a-marker', async (original) => ({
  ...await original<typeof import('../src/fees/p2a-marker')>(),
  useP2aMarkerSats: () => 240n,
}));
vi.mock('../src/build-mode', async (original) => ({
  ...await original<typeof import('../src/build-mode')>(),
  IS_DEMO_BUILD: true,
}));

const t = (key: string, values?: Record<string, string | number>) => translateMessage('en', key, values);
const MARKER = 'Protocol marker output (P2A)';

function nodesOf(children: ComponentChildren): VNode[] {
  if (Array.isArray(children)) return children.flatMap(nodesOf);
  if (children === null || typeof children !== 'object') return [];
  const node = children as VNode;
  return [node, ...nodesOf(node.props.children)];
}

function textOf(children: ComponentChildren): string {
  if (Array.isArray(children)) return children.map(textOf).join('');
  if (children === null || children === undefined || typeof children === 'boolean') return '';
  return typeof children === 'object' ? textOf((children as VNode).props.children) : String(children);
}

// The amount of each output row of the confirmation, the P2A marker row included.
function shownAmounts(summary: TransactionSummary): string[] {
  const dialog = TransactionSummaryDialog({ summary, locale: 'en', t, onConfirm: () => {}, onCancel: () => {} });
  return nodesOf(dialog)
    .filter((node) => (node.props as { class?: string }).class === 'transaction-output-row')
    .map((row) => textOf(nodesOf(row.props.children).filter((node) => node.type === 'strong')));
}

function claimPageSummary(records: { id: string; amountAtomic: bigint }[]) {
  replaceDemoLedger({ pending: 0n, available: 0n,
    records: records.map(({ id, amountAtomic }) => ({ id, amountAtomic: atomicZsat(amountAtomic) })) });
  const onTransaction = vi.fn();
  const page = ClaimPage({ api: {} as never, dataVersion: 0, locale: 'en', t, stage: 'market', onNavigate: () => {},
    snapshot: mockSnapshots.market, onTransaction } as never);
  const action = nodesOf(page).find((node) => (
    (node.props as { class?: string }).class === 'button button-primary button-wide'));
  (action!.props as unknown as { onClick: () => void }).onClick();
  return { page, summary: onTransaction.mock.calls[0][0] as TransactionSummary };
}

describe('the amounts a confirmation shows', () => {
  beforeEach(async () => {
    vi.stubGlobal('window', { setTimeout: (run: () => void) => { run(); return 1; } });
    await loadLocale('en');
    resetDemoLedger();
  });

  it.each(['semi', 'full'] as const)('shows a %s-privacy TRANSFER of 1 ZSAT as 1 ZSAT', (privacyMode) => {
    const summary = createNodeTransferSummary({ recipient: 'tzsat1recipient', amountZsat: 1n, networkFeeSats: 456n,
      privacyMode, voucherDebit: 1n, purpose: 'Transfer' });
    expect(shownAmounts(summary)[0]).toBe('1 ZSAT');
    expect(summary.transferAmountAtomic).toBe(ATOMIC_PER_ZSAT);
  });

  it('shows a CLAIM as the exact total of its records, fractions included', () => {
    const { page, summary } = claimPageSummary([
      { id: 'mint', amountAtomic: 10n * ATOMIC_PER_ZSAT + 60_000_000n },
      { id: 'reward', amountAtomic: 1_111n * ATOMIC_PER_ZSAT + 11_111_111n + 40_000_000n },
    ]);
    expect(shownAmounts(summary)[0]).toBe('1,122.11111111 ZSAT');
    expect(summary.claimAmountAtomic).toBe(112_211_111_111n);
    // The page shows the same exact amounts before the confirmation.
    const records = nodesOf(page).find((node) => (node.props as { class?: string }).class === 'claim-record-list')!;
    expect(textOf(records)).toContain('10.6 ZSAT');
    expect(textOf(records)).toContain('1,111.51111111 ZSAT');
    expect(textOf(nodesOf(page).find((node) => (
      (node.props as { class?: string }).class === 'claim-amount'))!)).toBe('1,122.11111111 ZSAT');
  });

  it('keeps showing LIST, STAKE and UNSTAKE amounts, which were atomic already', () => {
    const list = createListingSummary({ lotsAtomic: [5n * ATOMIC_PER_ZSAT, 7n * ATOMIC_PER_ZSAT],
      privacyMode: 'semi', priceSatsPerZsat: 40n, anchorSats: 660n, networkFeeSats: 800n, voucherDebitCount: 0n,
      burnAtomic: 17n, lotGrossPricesSats: [200n, 280n], copy: {
        listing: 'Listing', amount: 'Amount', lots: 'Lots', unitPrice: 'Price', lot: 'Lot', anchor: 'Anchor',
      } as never });
    expect(shownAmounts(list)).toEqual(['12 ZSAT', '660 sats', '240 sats']);
    const outputs = unstakeReturnOutputs({ stakeAtomic: (1_000n * ATOMIC_PER_ZSAT).toString() } as never, t as never);
    expect(shownAmounts({ kind: 'unstake', outputs, networkFeeSats: null, burnSats: 0n })[0]).toBe('1,000 ZSAT');
    expect(shownAmounts({ kind: 'stake', outputs, networkFeeSats: null, burnSats: 0n })[0]).toBe('1,000 ZSAT');
  });

  it('counts one P2A marker for each CANCEL transaction, one per listing', () => {
    const lot = (listing: string, lotIndex: number) => ({ listingTxid: listing.repeat(64), lotIndex });
    const marker = (lots: ReturnType<typeof lot>[]) => shownAmounts(createCancelSummary(lots, 50n, 'Refund')).at(-1);
    expect(t('market.p2aMarker')).toBe(MARKER);
    expect(marker([lot('a', 0)])).toBe('240 sats');
    expect(marker([lot('a', 0), lot('a', 1)])).toBe('240 sats');
    expect(marker([lot('a', 0), lot('b', 0)])).toBe('480 sats');
    expect(marker([lot('a', 0), lot('b', 0), lot('b', 1), lot('c', 3)])).toBe('720 sats');
  });

  it('counts one P2A marker for each referral identity registered', () => {
    const registration = (ownerPks?: string[]): TransactionSummary => ({ kind: 'referrer-registration', outputs: [],
      networkFeeSats: 1n, burnSats: 0n, networkFeePayer: 'wallet', referrerRegistrationOwnerPk: 'owner-1',
      ...(ownerPks ? { referrerRegistrationOwnerPks: ownerPks } : {}) });
    expect(shownAmounts(registration())).toEqual(['240 sats']);
    expect(shownAmounts(registration(['owner-1', 'owner-2', 'owner-3']))).toEqual(['720 sats']);
  });
});
