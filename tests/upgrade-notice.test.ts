import { describe, expect, it } from 'vitest';
import type { NodeUpgradeView } from '../src/api/node-upgrade';
import { upgradeNoticeLines } from '../src/components/UpgradeNotice';
import { getMessage, loadLocale, type Locale } from '../src/i18n';
import { getWalletErrorMessageKey } from '../src/wallet/error-message-key';

function translator(locale: Locale) {
  return (key: string, values?: Record<string, string | number>) => Object.entries(values ?? {})
    .reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)), getMessage(locale, key));
}

// Rule version 2 locked in for H = 336,000 (validator 4f68efee0 /status.upgrade).
const LOCKED: NodeUpgradeView = {
  runningVersion: 2, status: 'CURRENT', requiredUpgrade: null, lockedUpgrade: { V: 2, H: 336_000 }, quietPeriod: false,
};

describe('the rule upgrade notice above every page', () => {
  it('says when the locked rules take effect, in Chinese as the CTO specified, and in English', async () => {
    await loadLocale('zh-CN');
    expect(upgradeNoticeLines(LOCKED, 334_000, 'zh-CN', translator('zh-CN')))
      .toEqual({ locked: '规则 v2 将在高度 336,000 生效。', quiet: null });
    expect(upgradeNoticeLines(LOCKED, 334_000, 'en', translator('en')))
      .toEqual({ locked: 'Rules v2 take effect at block #336,000.', quiet: null });
  });

  it('adds that listing, buying and transfers are paused in the quiet period', async () => {
    await loadLocale('zh-CN');
    const quiet = { ...LOCKED, quietPeriod: true };
    expect(upgradeNoticeLines(quiet, 335_990, 'zh-CN', translator('zh-CN'))?.quiet)
      .toBe('新规则生效前暂停挂单、购买和转账，高度 336,000 起恢复。');
    expect(upgradeNoticeLines(quiet, 335_990, 'en', translator('en'))?.quiet)
      .toBe('Listing, buying and transfers are paused until the new rules take effect at block #336,000.');
  });

  it('says nothing without a locked upgrade, for a node without upgrade data, or once the rules apply', () => {
    const t = translator('en');
    expect(upgradeNoticeLines({ ...LOCKED, lockedUpgrade: null }, 334_000, 'en', t)).toBeNull();
    expect(upgradeNoticeLines(null, 334_000, 'en', t)).toBeNull();
    expect(upgradeNoticeLines(undefined, 334_000, 'en', t)).toBeNull();
    // At tip H - 1 the next block already runs rule version 2.
    expect(upgradeNoticeLines(LOCKED, 335_999, 'en', t)).toBeNull();
  });
});

describe('a transaction held back by a rule upgrade says why', () => {
  it('explains the quiet period and an outdated node in English and Chinese', async () => {
    await loadLocale('zh-CN');
    const quiet = getWalletErrorMessageKey('UPGRADE_QUIET_PERIOD') as string;
    expect(getMessage('zh-CN', quiet))
      .toBe('规则升级几个区块后生效，生效前暂停挂单、购买和转账，没有创建交易。请在新规则生效后再试。');
    expect(getMessage('en', quiet)).toBe('A rule upgrade takes effect in a few blocks. Listing, buying and transfers '
      + 'are paused until then, so no transaction was created. Try again once the new rules apply.');
    const outdated = getWalletErrorMessageKey('NODE_OUTDATED') as string;
    expect(getMessage('zh-CN', outdated)).toBe('该节点运行的规则已过时，拒绝了这个请求。请重试，钱包会不再使用该节点。');
    expect(getMessage('en', outdated))
      .toBe('The node runs outdated rules and refused the request. Try again: the wallet then leaves that node out.');
  });
});

// N3 (Fable re-review 2026-11-25).
describe('when the notice asks the full check, and what it keeps', () => {
  it('asks only while the snapshot announces an upgrade not yet in effect, or a quiet period', async () => {
    const { snapshotAnnouncesUpgrade } = await import('../src/components/UpgradeNotice');
    expect(snapshotAnnouncesUpgrade(LOCKED, 334_000)).toBe(true);
    expect(snapshotAnnouncesUpgrade(LOCKED, 335_999)).toBe(false);
    expect(snapshotAnnouncesUpgrade({ ...LOCKED, lockedUpgrade: null }, 334_000)).toBe(false);
    expect(snapshotAnnouncesUpgrade({ ...LOCKED, lockedUpgrade: null, quietPeriod: true }, 334_000)).toBe(true);
    expect(snapshotAnnouncesUpgrade(null, 334_000)).toBe(false);
    expect(snapshotAnnouncesUpgrade(undefined, 334_000)).toBe(false);
  });

  it('keeps the last agreed notice when a full check fails or the nodes are a block apart', async () => {
    const { nextAgreedNotice } = await import('../src/components/UpgradeNotice');
    const last = { upgrade: { lockedUpgrade: { V: 2, H: 336_000 }, quietPeriod: false }, height: 334_000 };
    const fresh = { ...last, height: 334_001 };
    expect(nextAgreedNotice(last, null)).toBe(last);
    expect(nextAgreedNotice(last, fresh)).toBe(fresh);
    expect(nextAgreedNotice(null, null)).toBeNull();
  });
});

describe('the notice for the rule version 3 upgrade', () => {
  it('names version 3 and its height, and the quiet period before it', async () => {
    await loadLocale('en');
    const v3 = { ...LOCKED, runningVersion: 3, lockedUpgrade: { V: 3, H: 340_000 } };
    const lines = upgradeNoticeLines({ ...v3, quietPeriod: true }, 339_990, 'en', translator('en'));
    expect(lines?.locked).toContain('3');
    expect(lines?.locked).toContain('340,000');
    expect(lines?.quiet).toContain('340,000');
    expect(upgradeNoticeLines(v3, 339_999, 'en', translator('en'))).toBeNull();
  });
});
