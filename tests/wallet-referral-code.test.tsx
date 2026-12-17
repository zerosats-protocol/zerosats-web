import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import en from '../src/i18n/en.json';
import zh from '../src/i18n/zh-CN.json';
import { WalletReferralCodeContent, WalletReferralLink } from '../src/components/WalletReferralCode';
import { CopyTextButton } from '../src/components/CopyTextButton';

const translate = (key: string) => ({
  'wallet.myReferralCode': en.wallet.myReferralCode,
  'wallet.referralCodeAfterMint': en.wallet.referralCodeAfterMint,
  'wallet.referralCodeReadFailed': en.wallet.referralCodeReadFailed,
})[key] ?? key;

function children(node: VNode): VNode[] {
  const value = node.props.children as VNode | VNode[];
  return (Array.isArray(value) ? value : [value]).filter(Boolean);
}

describe('wallet referral link', () => {
  it('copies the market link that carries the code', () => {
    const row = WalletReferralLink({
      code: 'tzref1abc', locale: 'zh-CN', t: (key) => key, origin: 'https://zerosats.test',
    });
    const value = children(children(row)[1]);

    expect(children(row)[0].props.children).toBe('wallet.myReferralLink');
    expect((value[1].props as unknown as { value: string }).value)
      .toBe('https://zerosats.test/zh-CN/market?ref=tzref1abc');
  });
});

describe('wallet referral code', () => {
  it('shows the complete code in title and ARIA and copies that exact code', () => {
    const code = 'trzref1abcdefgh1234567890wxyz';
    const row = WalletReferralCodeContent({ state: { code, loading: false, error: false }, t: translate });
    const value = children(children(row)[1]);

    expect(children(row)[0].props.children).toBe('My referral code');
    expect(value[0].props).toMatchObject({ title: code, 'aria-label': code });
    expect(value[0].props.children).toBe('trzref1a…7890wxyz');
    expect(value[1].type).toBe(CopyTextButton);
    expect((value[1].props as unknown as { value: string }).value).toBe(code);
  });

  it('shows both qualification paths when no code exists', () => {
    const row = WalletReferralCodeContent({ state: { code: '', loading: false, error: false }, t: translate });

    expect(children(row)[1].props.children).toBe('Available after your first mint or qualifying market buy');
    expect(zh.wallet.referralCodeAfterMint).toBe('铸造或合格购买后获得');
  });

  it('hides a stale code after a read failure', () => {
    const row = WalletReferralCodeContent({
      state: { code: 'trzref1stalecode', loading: false, error: true }, t: translate,
    });

    expect(children(row)[1].props.children).toBe('Could not read referral code.');
    expect(JSON.stringify(row)).not.toContain('trzref1stalecode');
  });

  it('keeps the referral code, link and payout address off the wallet panel and on the referral page', () => {
    const panel = ['WalletAccountControl', 'WalletAccountPanel'].map((name) => readFileSync(
      new URL(`../src/components/${name}.tsx`, import.meta.url), 'utf8')).join('\n');
    const page = readFileSync(new URL('../src/pages/ReferralPage.tsx', import.meta.url), 'utf8');

    expect(panel).not.toContain('WalletReferralCode');
    expect(panel).not.toContain('WalletReferrerPayout');
    expect(panel).toContain("onNavigate('referral')");
    expect(page).toContain('WalletReferrerPayout');
    // The referral page lists its parts in order: code and link first, then the payout address.
    expect(page.indexOf("t('referral.copyLink')")).toBeLessThan(page.indexOf('<WalletReferrerPayout'));
  });
});
