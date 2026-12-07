import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import { getMessage, loadLocale, type Locale } from '../src/i18n';
import { TransactionStatus, failedStepLabel } from '../src/components/TransactionStatus';

const LOCALES: Locale[] = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'];
const translate = (locale: Locale) => (key: string, values: Record<string, string | number> = {}) =>
  Object.entries(values).reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)),
    getMessage(locale, key));

// Retest 2026-11-22: a spend that found its notes held by an unconfirmed transaction showed "Generate proof failed",
// although no proof had started.
const heldState = { status: 'failed' as const, reason: {
  code: 'NOTES_PENDING_CONFIRMATION', messageKey: 'errors.notesPendingConfirmation',
} };

type StepNode = VNode<{ class?: string; 'aria-label'?: string; children?: unknown }>;

function renderedSteps(includesProof: boolean) {
  const view = TransactionStatus({ state: heldState, includesProof, locale: 'en', t: translate('en') });
  return { view, steps: view.props.children[0].props.children as StepNode[] };
}

describe('the step bar when the notes are held by an unconfirmed transaction', () => {
  it('says the notes are in use and waiting, not that the proof failed, and keeps the error text', () => {
    const { view, steps } = renderedSteps(true);
    expect(steps.map((step) => step.props.class)).toEqual(['waiting', '', '', '']);
    expect(steps[0].props['aria-label']).toBe('Notes in use, waiting for confirmation');
    expect(steps[0].props.children).toEqual([false, 'Notes in use, waiting for confirmation']);
    expect(JSON.stringify(steps)).not.toContain('Generate proof');
    expect(JSON.stringify(steps)).not.toContain('failed');
    expect(view.props.children[2].props.children).toBe('Some of this wallet\'s notes are in a transaction that has '
      + 'not confirmed yet, so they cannot be spent again. Wait for the confirmation, then try again.');
  });

  it('labels the stopped step the same way in a flow without a proof step', () => {
    const { steps } = renderedSteps(false);
    expect(steps.map((step) => [step.props.class, step.props['aria-label']])).toEqual([
      ['waiting', 'Notes in use, waiting for confirmation'], ['', undefined], ['', undefined],
    ]);
  });

  it('uses the new label in all six languages and still says "failed" for other errors', async () => {
    await Promise.all(LOCALES.map((locale) => loadLocale(locale)));
    expect(Object.fromEntries(LOCALES.map((locale) =>
      [locale, failedStepLabel('proving', 'NOTES_PENDING_CONFIRMATION', translate(locale))]))).toEqual({
      en: { label: 'Notes in use, waiting for confirmation', waiting: true },
      'zh-CN': { label: '票据被占用，等待确认', waiting: true },
      'zh-TW': { label: '票據被占用，等待確認', waiting: true },
      ja: { label: 'ノートが使用中、承認待ち', waiting: true },
      ko: { label: '노트 사용 중, 확인 대기', waiting: true },
      vi: { label: 'Ghi chú đang được dùng, chờ xác nhận', waiting: true },
    });
    expect(failedStepLabel('proving', 'STAKE_PAYOUT_IS_REFERRER_SCRIPT', translate('zh-CN')))
      .toEqual({ label: '生成证明失败', waiting: false });
  });
});
