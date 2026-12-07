import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import { getMessage, loadLocale } from '../src/i18n';
import { pendingClaimDetails } from '../src/components/HomePendingClaim';
import { homeMarketWaitBlocks } from '../src/pages/HomePage';
import { nodeSubtitleKey } from '../src/pages/NodePage';
import { MainNavigation, MobileNavigation } from '../src/components/SiteNavigation';
import {
  TransactionStatus, transactionFailedProgress, transactionProgress, transactionStepMessageKey,
} from '../src/components/TransactionStatus';
import { Skeleton } from '../src/components/Skeleton';
import { scheduleTransactionStatusDismiss } from '../src/components/TransactionOverlays';
import { isPrivacyPaymentModeAvailable } from '../src/wallet/privacy-payment-mode';
import { runNodeTransaction } from '../src/wallet/node-transactions';
import type { TransactionSummary } from '../src/api/types';

const translate = (locale: 'en' | 'zh-CN') => (key: string, values: Record<string, string | number> = {}) =>
  Object.entries(values).reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)),
    getMessage(locale, key));

describe('nodes preview copy and gates', () => {
  it('defaults to semi privacy and says who pays the network fee', async () => {
    await loadLocale('en');
    await loadLocale('zh-CN');
    expect(isPrivacyPaymentModeAvailable('TRANSFER', 'signet', 'semi')).toBe(true);
    expect(isPrivacyPaymentModeAvailable('TRANSFER', 'signet', 'full')).toBe(true);
    expect(isPrivacyPaymentModeAvailable('LIST', 'regtest', 'full')).toBe(false);
    expect(translate('en')('wallet.fullPrivacyUnavailable'))
      .toBe('Your BTC wallet pays the network fee');
    expect(translate('zh-CN')('wallet.fullPrivacyUnavailable'))
      .toBe('网络费由你的 BTC 钱包支付');
  });

  it('describes both ways to earn a referral code after mint closes', async () => {
    await loadLocale('en');
    await loadLocale('zh-CN');
    expect(translate('en')('referral.mintForCode'))
      .toBe('Mint or make a qualifying market buy to get a code');
    expect(translate('zh-CN')('wallet.referralCodeAfterMint'))
      .toBe('铸造或合格购买后获得');
  });

  it('shows a proof state without a transaction id and keeps it visible', () => {
    const view = TransactionStatus({ state: { status: 'proving' }, locale: 'en', t: translate('en') });
    expect(view.props.children[0].props.children[0].props['aria-current']).toBe('step');
    expect(scheduleTransactionStatusDismiss('proving', () => {})).toBeUndefined();
    expect(translate('zh-CN')('transaction.generatingProof')).toBe('正在生成证明，可能要等一会儿…');
  });

  it('uses the active proof label only while proving and a completed label afterward', () => {
    expect(transactionStepMessageKey('proving', true)).toBe('transaction.generatingProof');
    expect(transactionStepMessageKey('proving', false)).toBe('transaction.proofGenerated');
    expect(translate('en')('transaction.generatingProof')).toBe('Generating the proof. This can take a moment…');
    expect(translate('en')('transaction.proofGenerated')).toBe('Proof generated');
    expect(translate('zh-CN')('transaction.proofGenerated')).toBe('证明已生成');
  });

  it('marks the failed proof step without leaving a current or animated step', () => {
    const state = { status: 'failed' as const, reason: {
      code: 'STAKE_PAYOUT_IS_REFERRER_SCRIPT', messageKey: 'errors.stakePayoutIsReferrerScript',
    } };
    const view = TransactionStatus({ state, locale: 'en', t: translate('en') });
    const steps = view.props.children[0].props.children as VNode<{
      class?: string; 'aria-label'?: string; children?: unknown;
    }>[];
    expect(steps.filter((step) => step.props.class === 'current')).toHaveLength(0);
    expect(steps[0].props.class).toBe('failed');
    expect(steps[0].props['aria-label']).toBe('Generate proof failed');
    expect(steps[0].props.children).toEqual([false, 'Generate proof failed']);
    expect(translate('zh-CN')('transaction.stepFailed', { step: '生成证明' })).toBe('生成证明失败');
    expect(transactionFailedProgress('mempool').map(({ step, failed, complete }) => ({ step, failed, complete })))
      .toEqual([
        { step: 'proving', failed: false, complete: true },
        { step: 'signed', failed: false, complete: true },
        { step: 'mempool', failed: true, complete: false },
        { step: 'confirmed', failed: false, complete: false },
      ]);
    expect(transactionFailedProgress('proving', false).filter((step) => step.failed).map((step) => step.step))
      .toEqual(['signed']);
  });

  it('uses a neutral step label for a non-transfer spend', () => {
    const state = { status: 'signed' as const, txid: '0'.repeat(64),
      operationStep: { kind: 'spend' as const, number: 1, total: 1 } };
    const view = TransactionStatus({ state, locale: 'en', t: translate('en') });
    expect(view.props.children[1].props.children).toBe('Step 1 of 1');
    expect(translate('zh-CN')('transaction.transferStepSpend', { number: 1, total: 1 }))
      .toBe('第 1 步，共 1 步');
  });

  it('labels a step of a multi-listing CANCEL as a cancel, not a transfer', () => {
    const state = { status: 'confirmed' as const, txid: '0'.repeat(64), height: 7,
      operationStep: { kind: 'cancel' as const, number: 1, total: 2 } };
    const view = TransactionStatus({ state, locale: 'en', t: translate('en') });
    expect(view.props.children[1].props.children).toBe('Canceling: Step 1 of 2');
    expect(translate('zh-CN')('transaction.cancelStep', { number: 2, total: 2 })).toBe('撤销：第 2 步，共 2 步');
  });

  it('selects node-specific copy only in nodes mode', () => {
    expect(nodeSubtitleKey(true)).toBe('node.subtitleNodes');
    expect(nodeSubtitleKey(false)).toBe('node.subtitle');
    expect(translate('en')(nodeSubtitleKey(true))).toBe('Node status and your stake on this node.');
    expect(translate('zh-CN')(nodeSubtitleKey(true))).toBe('节点状态与本节点的质押。');
    expect(translate('en')(nodeSubtitleKey(false)))
      .toBe('Node status and activity from the mock node interface.');
    expect(translate('zh-CN')(nodeSubtitleKey(false))).toBe('来自 mock 节点接口的状态和活动。');
  });

  it.each([
    ['proving', 0, []],
    ['signed', 1, ['proving']],
    ['mempool', 2, ['proving', 'signed']],
    ['confirmed', 3, ['proving', 'signed', 'mempool', 'confirmed']],
  ] as const)('marks the exact current and completed steps at %s', (status, currentIndex, completed) => {
    const steps = transactionProgress(status);
    expect(steps.findIndex((step) => step.current)).toBe(currentIndex);
    expect(steps.filter((step) => step.complete).map((step) => step.step)).toEqual(completed);
  });

  it('omits the proof step for a flow without a proof, such as MINT', () => {
    expect(transactionProgress('signed', false).map((step) => step.step)).toEqual(['signed', 'mempool', 'confirmed']);
    expect(transactionProgress('confirmed', false).filter((step) => step.complete).map((step) => step.step))
      .toEqual(['signed', 'mempool', 'confirmed']);
    expect(transactionProgress('mempool', false).findIndex((step) => step.current)).toBe(1);
  });

  it('renders the loading label for assistive technology', () => {
    const view = Skeleton({ width: '8ch', height: '1em', label: 'Loading balance' });
    expect(view.props.role).toBe('status');
    expect(view.props['aria-label']).toBe('Loading balance');
    expect(view.props.style).toEqual({ width: '8ch', height: '1em' });
  });

  it.each([
    { kind: 'claim', claimRecordIds: [] },
    { kind: 'transfer', transferRecipient: 'recipient', transferAmountAtomic: 1n, transferPrivacyMode: 'semi' },
    { kind: 'stake', stakeNodePublicKey: '0'.repeat(64) },
    { kind: 'list', marketPrivacyMode: 'semi' },
  ] as const)('yields proving before attempting a $kind proof', async (input) => {
    const transaction = runNodeTransaction({
      outputs: [], networkFeeSats: 0n, burnSats: 0n, ...input,
    } as TransactionSummary);
    expect((await transaction.next()).value).toEqual({ status: 'proving' });
    expect((await transaction.next()).value).toEqual({
      status: 'failed', reason: { code: 'WALLET_NOT_CONNECTED', messageKey: 'errors.walletNotConnected' },
    });
  });

  it('removes mint links after mint closes and retains them while mint is open', () => {
    const props = { pageName: 'home', locale: 'en' as const, t: translate('en'), onNavigate: () => {} };
    const desktopOpen = MainNavigation({ ...props, mintClosed: false }).props.children as VNode<{ item: string }>[];
    const desktopClosed = MainNavigation({ ...props, mintClosed: true }).props.children as VNode<{ item: string }>[];
    const mobileClosed = MobileNavigation({ ...props, mintClosed: true }).props.children as VNode<{ item: string }>[];
    expect(desktopOpen.map((link) => link.props.item)).toEqual(['mint', 'market', 'transfer']);
    expect(desktopClosed.map((link) => link.props.item)).toEqual(['market', 'transfer']);
    expect(mobileClosed.map((link) => link.props.item)).toEqual(['market', 'transfer']);
    expect(homeMarketWaitBlocks(3)).toBe(3);
    expect(homeMarketWaitBlocks(null)).toBeNull();
    expect(translate('zh-CN')('home.marketOpensIn', { blocks: 3 })).toBe('3 块后开放');
    expect(translate('zh-CN')('home.ctaTrade')).toBe('交易');
    expect(translate('zh-CN')('home.ctaTransfer')).toBe('转账');
    expect(translate('zh-CN')('home.mintEndedResults')).toBe('铸造已结束 · 查看铸造结果');
  });

  it('formats pending atomic ZSAT and vouchers, then omits an empty balance', () => {
    const base = { availableZsat: 0n, pendingZsat: 0n, voucherCount: 0n };
    const details = pendingClaimDetails({ ...base, pendingAtomic: 123_45000000n,
      pendingVoucherCount: 2n }, 'en');
    expect(details).toEqual({ amount: '123.45', vouchers: '2' });
    expect(translate('en')('home.pendingClaim', details!))
      .toBe('You have 123.45 ZSAT and 2 privacy vouchers to claim');
    expect(pendingClaimDetails({ ...base, pendingAtomic: 0n, pendingVoucherCount: 0n }, 'en')).toBeNull();
    expect(translate('zh-CN')('home.pendingClaim', { amount: '123.45', vouchers: '2' }))
      .toBe('你有 123.45 ZSAT 和 2 张券可领取');
  });
});
