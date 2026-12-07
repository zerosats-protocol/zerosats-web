import type { VNode } from 'preact';
import { describe, expect, it } from 'vitest';
import { TestnetNotice } from '../src/components/TestnetNotice';
import { PageFrame } from '../src/components/PageFrame';
import { getMessage, loadLocale, type Locale } from '../src/i18n';

type NoticeNode = VNode<{ class: string; role: string; children: VNode<{ fallback: string;
  children: VNode<{ text: string }> }> }>;
const noticeText = (notice: unknown) => {
  const suspense = (notice as NoticeNode).props.children;
  // The plain text until the line-tail layout has loaded, then the same text with it.
  expect(suspense.props.children.props.text).toBe(suspense.props.fallback);
  return suspense.props.fallback;
};

// docs.securityBody before the split (marketing Q1, mainnet item M2): the testnet line reads exactly as it did.
const BEFORE_SPLIT: Record<Locale, string> = {
  en: 'This is a testnet version. Rules and numbers may still change. Never enter your recovery phrase on a website.',
  'zh-CN': '这是测试网版本，规则和数字仍可能调整。不要在网站输入助记词。',
  'zh-TW': '這是測試網版本，規則和數字仍可能調整。請勿在網站輸入復原助記詞。',
  ja: 'これはテストネット版です。ルールと数値は今後変更されることがあります。ウェブサイトにリカバリーフレーズを入力しないでください。',
  ko: '테스트넷 버전입니다. 규칙과 숫자는 계속 변경될 수 있습니다. 웹사이트에 복구 문구를 입력하지 마세요.',
  vi: 'Đây là phiên bản mạng thử nghiệm. Quy tắc và các con số vẫn có thể thay đổi. Không nhập cụm từ khôi phục vào '
    + 'trang web.',
};

describe('the notice at the top of the documentation, the home page and the market', () => {
  it('reads as before on a test network, in every language', async () => {
    for (const locale of Object.keys(BEFORE_SPLIT) as Locale[]) {
      await loadLocale(locale);
      const t = (key: string) => getMessage(locale, key);
      const notice = TestnetNotice({ locale, t, network: 'signet' }) as NoticeNode;
      expect(notice.props.class).toBe('docs-testnet-notice');
      expect(notice.props.role).toBe('note');
      expect(noticeText(notice), locale).toBe(BEFORE_SPLIT[locale]);
      expect(noticeText(TestnetNotice({ locale, t, network: 'regtest', keepSeedPhraseWarning: true })))
        .toBe(BEFORE_SPLIT[locale]);
    }
  });

  it('keeps only the seed phrase warning on mainnet, and only in the documentation', async () => {
    await loadLocale('zh-CN');
    const t = (key: string) => getMessage('zh-CN', key);
    expect(noticeText(TestnetNotice({ locale: 'zh-CN', t, network: 'mainnet', keepSeedPhraseWarning: true })))
      .toBe('不要在网站输入助记词。');
    expect(TestnetNotice({ locale: 'zh-CN', t, network: 'mainnet' })).toBeNull();
  });

  it('sits above the page heading when a page passes it', () => {
    const notice = <p>notice</p>;
    const frame = PageFrame({ locale: 'en', eyebrow: 'Market', title: 'Market', subtitle: '', t: (key) => key, notice,
      children: null }) as VNode<{ children: unknown[] }>;
    expect(frame.props.children[0]).toBe(notice);
    expect((frame.props.children[1] as VNode<{ class: string }>).props.class).toBe('page-heading');
  });
});
