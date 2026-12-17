import type { VNode } from 'preact';
import { describe, expect, it } from 'vitest';
import { TestnetNotice } from '../src/components/TestnetNotice';
import { PageFrame } from '../src/components/PageFrame';
import { RehearsalNotice } from '../src/components/RehearsalNotice';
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

  // The line is above the header of every page (SiteHeader), so the testnet sentence is not added.
  it('says on the rehearsal, in every language, that its coins have no value and who made its proof keys', async () => {
    const lines: Record<Locale, string> = {
      en: 'Rehearsal. The coins here have no value. The project made the proof keys alone and could forge proofs on '
        + 'this network.',
      'zh-CN': '演练，币没有价值。证明密钥由项目方单方生成，项目方在这个网络上有能力伪造证明。',
      'zh-TW': '演練，幣沒有價值。證明金鑰由專案方單方產生，專案方在這個網路上有能力偽造證明。',
      ja: 'これはリハーサルです。ここのコインに価値はありません。証明鍵はプロジェクトが単独で生成したもので、'
        + 'プロジェクトはこのネットワークで証明を偽造できます。',
      ko: '리허설입니다. 여기의 코인은 가치가 없습니다. 증명 키는 프로젝트가 단독으로 만들었으며, '
        + '프로젝트는 이 네트워크에서 증명을 위조할 수 있습니다.',
      vi: 'Đây là bản diễn tập. Coin ở đây không có giá trị. Khóa chứng minh do một mình dự án tạo ra, '
        + 'nên dự án có thể giả mạo chứng minh trên mạng này.',
    };
    for (const locale of Object.keys(lines) as Locale[]) {
      await loadLocale(locale);
      const t = (key: string) => getMessage(locale, key);
      const line = RehearsalNotice({ t, network: 'rehearsal' }) as VNode<{ role: string; children: string }>;
      expect(line.props).toMatchObject({ role: 'note', children: lines[locale] });
      for (const network of ['mainnet', 'signet', 'regtest'] as const) {
        expect(RehearsalNotice({ t, network })).toBeNull();
      }
      expect(TestnetNotice({ locale, t, network: 'rehearsal' })).toBeNull();
      for (const network of ['mainnet', 'signet', 'regtest', 'rehearsal']) {
        expect(getMessage(locale, `wallet.networkName.${network}`)).not.toContain('networkName');
      }
    }
  });

  it('sits above the page heading when a page passes it', () => {
    const notice = <p>notice</p>;
    const frame = PageFrame({ locale: 'en', eyebrow: 'Market', title: 'Market', subtitle: '', t: (key) => key, notice,
      children: null }) as VNode<{ children: unknown[] }>;
    expect(frame.props.children[0]).toBe(notice);
    expect((frame.props.children[1] as VNode<{ class: string }>).props.class).toBe('page-heading');
  });
});
