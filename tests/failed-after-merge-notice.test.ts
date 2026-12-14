import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import { getMessage, loadLocale, type Locale } from '../src/i18n';
import { TransactionStatus } from '../src/components/TransactionStatus';

const LOCALES: Locale[] = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'];

// The notice as read top to bottom: its heading, then its messages.
function noticeText(locale: Locale, afterMerge?: boolean) {
  const view = TransactionStatus({ locale, t: (key) => getMessage(locale, key), state: { status: 'failed', afterMerge,
    reason: { code: 'UPGRADE_QUIET_PERIOD', messageKey: 'errors.upgradeQuietPeriod' } } });
  return (view.props.children as Array<VNode<{ children?: unknown }> | undefined>)
    .filter((node) => node && ['strong', 'span'].includes(String(node.type))).map((node) => node!.props.children);
}

describe('the failure notice after a confirmed merge', () => {
  it('first says the merge was sent and confirmed, then the usual reason, in all six languages', async () => {
    await Promise.all(LOCALES.map((locale) => loadLocale(locale)));
    const openings = LOCALES.map((locale) => {
      const [heading, reason] = noticeText(locale);
      expect(reason).toBe(getMessage(locale, 'errors.upgradeQuietPeriod'));
      const after = noticeText(locale, true);
      expect(after).toEqual([heading, getMessage(locale, 'transaction.failedAfterMerge'), reason]);
      return after[1];
    });
    expect(new Set(openings).size).toBe(LOCALES.length);
    expect(openings[0]).toContain('was sent and is confirmed');
    expect(openings[1]).toBe('合并票据的交易已经发送并确认。下面的提示只针对合并之后的这一步。');
  });
});
