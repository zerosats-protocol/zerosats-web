import { describe, expect, it } from 'vitest';
import { buildDerivationMessage } from 'zerosats-validator/consensus/browser';
import zh from '../src/i18n/zh-CN.json';
import { getMessage, loadLocale, locales } from '../src/i18n';
import { WalletConnectionHintText } from '../src/components/WalletConnectionHint';

describe('wallet connection hint', () => {
  it('shows only the short signing hint while connecting', () => {
    const hint = WalletConnectionHintText({ connecting: true, t: (key) => getMessage('en', key) });
    expect(hint?.props.children).toBe(
      'Your wallet will ask you to sign the same text twice to create your ZSAT key. '
        + 'The text is in English whatever language this site is in.',
    );
    expect(JSON.stringify(hint)).not.toContain(buildDerivationMessage({
      network: 'regtest', purpose: 'spend-key-v1',
    }));
    expect(zh.wallet.signingHint).toBe('钱包会请你签名同一段文字两次，用于生成 ZSAT 密钥。这段文字固定为英文，不随网站语言变化。');
  });

  // Founder feedback 11-04: the wallet's text did not follow the site language. It cannot: the signed text derives the
  // ZSAT keys (a validator constant), so a translated text would give every language a different key. The hint, in the
  // page's language, says so instead.
  it('says in every language that the signed text is the same English text', async () => {
    await Promise.all(locales.map((locale) => loadLocale(locale)));
    const message = buildDerivationMessage({ network: 'signet', purpose: 'spend-key-v1' });
    expect(message.split('\n')[1])
      .toBe('This signature creates your ZSAT private keys. Any other website asking you to sign this text is phishing.');
    expect(Object.fromEntries(locales.map((locale) => [locale, getMessage(locale, 'wallet.signingHint')]))).toEqual({
      en: 'Your wallet will ask you to sign the same text twice to create your ZSAT key. '
        + 'The text is in English whatever language this site is in.',
      'zh-CN': '钱包会请你签名同一段文字两次，用于生成 ZSAT 密钥。这段文字固定为英文，不随网站语言变化。',
      'zh-TW': '錢包會請你對同一段文字簽名兩次，以產生你的 ZSAT 金鑰。這段文字固定為英文，不隨網站語言改變。',
      ja: 'ZSAT キーを作成するため、ウォレットが同じテキストへの署名を 2 回求めます。このテキストはサイトの言語にかかわらず英語です。',
      ko: 'ZSAT 키를 만들기 위해 지갑이 같은 문구에 두 번 서명하도록 요청합니다. 이 문구는 사이트 언어와 관계없이 영어로 표시됩니다.',
      vi: 'Ví của bạn sẽ yêu cầu ký cùng một đoạn văn bản hai lần để tạo khóa ZSAT của bạn. '
        + 'Đoạn văn bản này luôn bằng tiếng Anh, dù trang đang dùng ngôn ngữ nào.',
    });
  });

  it('removes the hint when connection finishes or fails', () => {
    expect(WalletConnectionHintText({ connecting: false, t: (key) => getMessage('en', key) })).toBeNull();
  });
});
