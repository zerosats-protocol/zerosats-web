import { describe, expect, it } from 'vitest';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { selectNetworkBlocks } from '../src/docs/document-network-blocks';
import { createDocsMarkdownPlugin, renderDocumentMarkdown } from '../src/docs/markdown-documents';
import { DOCUMENT_LOCALES } from '../src/docs/document-formatting';

const CHAPTER_IDS = ['abstract', 'principles', 'guide', 'design', 'minting', 'market', 'nodes', 'vouchers',
  'risks', 'reference', 'prior-art'];
const SOURCE = ['Before.', '', '<!-- signet-only -->', '### Testing on signet', '', 'Faucet.', '<!-- /signet-only -->',
  '', 'After.'].join('\n');

// Every chapter in every language, as the docs plugin builds it for one network.
async function builtChapters(network: ZsatNetwork): Promise<Map<string, string>> {
  const plugin = createDocsMarkdownPlugin(network);
  const load = plugin.load as (id: string) => Promise<string>;
  const chapters = new Map<string, string>();
  for (const locale of DOCUMENT_LOCALES) {
    for (const id of CHAPTER_IDS) chapters.set(`${locale}/${id}`, await load(`\0virtual:zerosats-docs/${locale}/${id}`));
  }
  return chapters;
}

describe('documentation blocks for the test networks only', () => {
  it('drops the block with its markers on mainnet and only the markers on signet and regtest', () => {
    expect(selectNetworkBlocks(SOURCE, 'mainnet')).toBe('Before.\n\n\nAfter.');
    const testnetText = 'Before.\n\n### Testing on signet\n\nFaucet.\n\nAfter.';
    expect(selectNetworkBlocks(SOURCE, 'signet')).toBe(testnetText);
    expect(selectNetworkBlocks(SOURCE, 'regtest')).toBe(testnetText);
    expect(selectNetworkBlocks('No block.\n', 'mainnet')).toBe('No block.\n');
  });

  it('stops on a block that is not closed, nested or closed without opening', () => {
    expect(() => selectNetworkBlocks('<!-- signet-only -->\nText', 'signet')).toThrow('has no <!-- /signet-only -->');
    expect(() => selectNetworkBlocks('<!-- signet-only -->\n<!-- signet-only -->\n<!-- /signet-only -->', 'signet'))
      .toThrow('documentation line 2: <!-- signet-only --> inside a signet-only block');
    expect(() => selectNetworkBlocks('Text\n<!-- /signet-only -->', 'mainnet'))
      .toThrow('documentation line 2: <!-- /signet-only --> outside a signet-only block');
  });

  // B8 (Fable review 2026-11-25): a marker written slightly wrong is not a marker, so its block reached mainnet.
  it('stops on any line that mentions signet-only but is not an exact marker', () => {
    for (const near of ['<!-- Signet-only -->', '<!--signet-only-->', '<!-- signet-only-->', '<!-- / signet-only -->',
      '<!-- SIGNET-ONLY -->', 'Text <!-- signet-only --> on one line']) {
      expect(() => selectNetworkBlocks(`Before.\n${near}\nFaucet.\n<!-- /signet-only -->`, 'mainnet'))
        .toThrow('documentation line 2: write the marker exactly as <!-- signet-only --> or <!-- /signet-only -->');
    }
    expect(() => renderDocumentMarkdown('Before.\n<!--signet-only-->\nFaucet.\n', 'en'))
      .toThrow('documentation with a network block needs the build network');
    expect(selectNetworkBlocks('  <!-- signet-only -->  \nFaucet.\n<!-- /signet-only -->', 'mainnet')).toBe('');
    // B9: a marker inside a quote, or lines split by a lone carriage return, are not markers either.
    expect(() => selectNetworkBlocks('A\n> <!-- signet-only -->\n> Faucet.\n> <!-- /signet-only -->', 'mainnet'))
      .toThrow('documentation line 2');
    expect(() => selectNetworkBlocks('A\r<!-- signet-only -->\rFaucet.\r<!-- /signet-only -->', 'mainnet'))
      .toThrow('documentation line 1');
    // CRLF line ends are lines: the block is dropped.
    expect(selectNetworkBlocks('A\r\n<!-- signet-only -->\r\nFaucet.\r\n<!-- /signet-only -->\r\nB', 'mainnet'))
      .toBe('A\nB');
  });

  // Design DESIGN-MINT-REFERRAL-BTC-20261207 section 4: each network's docs state the MINT referral its nodes run.
  it('keeps the MINT referral block of the build network\'s mode only', () => {
    const source = ['A', '<!-- referral-btc -->', 'BTC 10%.', '<!-- /referral-btc -->', '<!-- referral-zsat -->',
      'ZSAT note.', '<!-- /referral-zsat -->', 'B'].join('\n');
    expect(selectNetworkBlocks(source, 'mainnet')).toBe('A\nBTC 10%.\nB');
    expect(selectNetworkBlocks(source, 'signet')).toBe('A\nZSAT note.\nB');
    expect(selectNetworkBlocks(source, 'regtest')).toBe('A\nZSAT note.\nB');
    expect(() => selectNetworkBlocks('<!-- referral-btc -->\nA\n<!-- /referral-zsat -->', 'mainnet'))
      .toThrow('documentation line 3: <!-- /referral-zsat --> inside a referral-btc block');
    expect(() => selectNetworkBlocks('<!-- Referral-BTC -->\nA', 'mainnet'))
      .toThrow('write the marker exactly as <!-- referral-btc --> or <!-- /referral-btc -->');
    expect(() => selectNetworkBlocks('<!-- referral-zsat -->\nA', 'signet'))
      .toThrow('<!-- referral-zsat --> has no <!-- /referral-zsat -->');
  });

  it('never renders a block without knowing the build network', () => {
    expect(() => renderDocumentMarkdown(SOURCE, 'en')).toThrow('needs the build network');
    expect(renderDocumentMarkdown(SOURCE, 'en', 'mainnet')).not.toContain('Faucet');
    const signet = renderDocumentMarkdown(SOURCE, 'en', 'signet');
    expect(signet).toContain('Testing on signet</h3>');
    expect(signet).toContain('Faucet.');
    expect(signet).not.toContain('signet-only');
  });

  it('leaves no signet faucet in any chapter of a mainnet documentation build', async () => {
    const chapters = await builtChapters('mainnet');
    expect(chapters.size).toBe(DOCUMENT_LOCALES.length * CHAPTER_IDS.length);
    for (const [chapter, module] of chapters) {
      expect(module, chapter).not.toContain('bitcoinsignetfaucet');
      expect(module, chapter).not.toContain('signet-only');
    }
  });

  it('shows "testing on signet" in 2.1 of every language on signet, with the lot price and buyer fee', async () => {
    const chapters = await builtChapters('signet');
    // Validator dcdbd1b1b: MIN_LOT_PRICE_SATS 100,000 and BUYER_FIXED_FEE_SATS 2,500, in each language's digits.
    const headings: Record<string, [string, string, string]> = {
      en: ['Testing on signet', '100,000', '2,500'],
      'zh-CN': ['在 signet 上测试', '100,000', '2,500'],
      'zh-TW': ['在 signet 上測試', '100,000', '2,500'],
      ja: ['signet でのテスト', '100,000', '2,500'],
      ko: ['signet에서 테스트하기', '100,000', '2,500'],
      vi: ['Thử nghiệm trên signet', '100.000', '2.500'],
    };
    for (const [locale, [heading, lotPrice, buyerFee]] of Object.entries(headings)) {
      const guide = chapters.get(`${locale}/guide`) as string;
      expect(guide, locale).toContain(`<h3>${heading}</h3>`);
      expect(guide, locale).toContain('<a href=\\"https://bitcoinsignetfaucet.com\\">');
      expect(guide, locale).toContain(`data-constant=\\"MIN_LOT_PRICE_SATS\\">${lotPrice}</a>`);
      expect(guide, locale).toContain(`data-constant=\\"BUYER_FIXED_FEE_SATS\\">${buyerFee}</a>`);
      // Between 2.1 and 2.2: the section numbers stay as they were.
      expect(guide.indexOf(heading), locale).toBeGreaterThan(guide.indexOf('id=\\"2-1\\"'));
      expect(guide.indexOf(heading), locale).toBeLessThan(guide.indexOf('id=\\"2-2\\"'));
    }
  });

  // The project does not top testers up with signet bitcoin. Item 3 of "testing on signet" says
  // what the faucet gives (at most about 50,000 sats a day, at least 3 days for one lot) and no longer asks for an
  // address in a Telegram group.
  it('asks nobody in 2.1 to leave an address for a top-up, and states the faucet arithmetic instead', async () => {
    const chapters = await builtChapters('signet');
    const dailyLimit: Record<string, string> = { en: '50,000', 'zh-CN': '50,000', 'zh-TW': '50,000', ja: '50,000',
      ko: '50,000', vi: '50.000' };
    for (const locale of DOCUMENT_LOCALES) {
      const guide = chapters.get(`${locale}/guide`) as string;
      const section = guide.slice(guide.indexOf('id=\\"2-1\\"'), guide.indexOf('id=\\"2-2\\"'));
      expect(section.length, locale).toBeGreaterThan(0);
      for (const word of ['Telegram', 'top up', 'top you up', '补到', '補到', '補充', '채워', 'bù cho']) {
        expect(section, `${locale} ${word}`).not.toContain(word);
      }
      expect(section, locale).toContain(`${dailyLimit[locale]} sats`);
    }
  });

  // After the signet line of the signed text, 2.2 says where the test network is and that the mainnet site is
  // zerosats.com itself. Signet only.
  const SIGNET_DOMAIN: Record<string, string> = {
    en: 'It is a subdomain of zerosats.com, so signing the text here is expected; '
      + 'the mainnet site is zerosats.com itself.',
    'zh-CN': '它是 zerosats.com 下的子域名，在这里签这段文字是正常的；主网的网站就是 zerosats.com 本身。',
    'zh-TW': '它是 zerosats.com 下的子網域，在這裡簽這段文字是正常的；主網的網站就是 zerosats.com 本身。',
    ja: 'zerosats.com のサブドメインなので、ここで署名するのは正常です。メインネットのサイトは zerosats.com そのものです。',
    ko: 'zerosats.com의 하위 도메인이므로 여기서 서명하는 것은 정상입니다. 메인넷 사이트는 zerosats.com 자체입니다.',
    vi: 'Đây là tên miền con của zerosats.com, nên ký đoạn văn bản này ở đây là bình thường; '
      + 'trang mainnet chính là zerosats.com.',
  };

  it('says in 2.2 of every language on signet that the test network is at signet.zerosats.com', async () => {
    const chapters = await builtChapters('signet');
    for (const [locale, sentence] of Object.entries(SIGNET_DOMAIN)) {
      const guide = chapters.get(`${locale}/guide`) as string;
      const section = guide.slice(guide.indexOf('id=\\"2-2\\"'), guide.indexOf('id=\\"2-3\\"'));
      expect(section, locale).toContain(sentence);
      expect(section, locale).toContain('<a href=\\"https://signet.zerosats.com\\">');
    }
  });

  it('leaves signet.zerosats.com out of every chapter of a mainnet build', async () => {
    const chapters = await builtChapters('mainnet');
    for (const [chapter, module] of chapters) {
      expect(module, chapter).not.toContain('signet.zerosats.com');
      for (const sentence of Object.values(SIGNET_DOMAIN)) expect(module, chapter).not.toContain(sentence);
    }
  });

  // Signet runs on development proving keys; 3.6 says so on signet only.
  const DEVELOPMENT_KEYS: Record<string, string> = {
    en: 'development proving keys that did not come from a ceremony',
    'zh-CN': '开发用的证明密钥，没有经过仪式',
    'zh-TW': '開發用的證明金鑰，沒有經過儀式',
    ja: 'セレモニーを経ていない開発用の証明鍵',
    ko: '세리머니를 거치지 않은 개발용 증명 키',
    vi: 'khóa chứng minh dành cho phát triển, không được tạo qua nghi thức',
  };

  it('says at the end of 3.6 on signet that signet uses development proving keys', async () => {
    const chapters = await builtChapters('signet');
    for (const [locale, phrase] of Object.entries(DEVELOPMENT_KEYS)) {
      const design = chapters.get(`${locale}/design`) as string;
      expect(design, locale).toContain(phrase);
      expect(design.indexOf(phrase), locale).toBeGreaterThan(design.indexOf('id=\\"3-6\\"'));
      expect(design.indexOf(phrase), locale).toBeLessThan(design.indexOf('id=\\"3-7\\"'));
    }
  });

  it('leaves the development proving keys sentence out of every chapter of a mainnet build', async () => {
    const chapters = await builtChapters('mainnet');
    for (const [chapter, module] of chapters) {
      for (const phrase of Object.values(DEVELOPMENT_KEYS)) expect(module, chapter).not.toContain(phrase);
    }
  });

  // Design DESIGN-MINT-REFERRAL-BTC-20261207 section 4 (CTO: no "same price" wording; zh and en first).
  it('states the BTC referral in the mainnet build and the ZSAT reward in the signet build', async () => {
    const [mainnet, signet] = [await builtChapters('mainnet'), await builtChapters('signet')];
    const phrases: Record<string, [string, string]> = {
      en: ['10% of its price (rounded down) in bitcoin', 'credits that referrer with'],
      'zh-CN': ['价款的 10%（向下取整）以比特币', '每份给该引荐人记'],
    };
    for (const [locale, [btc, zsat]] of Object.entries(phrases)) {
      expect(mainnet.get(`${locale}/minting`), locale).toContain(btc);
      expect(mainnet.get(`${locale}/minting`), locale).not.toContain(zsat);
      expect(signet.get(`${locale}/minting`), locale).toContain(zsat);
      expect(signet.get(`${locale}/minting`), locale).not.toContain(btc);
      for (const id of CHAPTER_IDS) {
        const chapter = mainnet.get(`${locale}/${id}`) as string;
        for (const phrase of ['same price', '人人同价', '价格相同', 'no-referrer address (ZSAT', '无引荐人地址（ZSAT']) {
          expect(chapter, `${locale}/${id} ${phrase}`).not.toContain(phrase);
        }
      }
    }
    // Every language: only the btc-10pct text names the 546 sats floor of a referral payment.
    for (const locale of DOCUMENT_LOCALES) {
      expect(mainnet.get(`${locale}/minting`), locale).toContain('546');
      expect(signet.get(`${locale}/minting`), locale).not.toContain('546');
      expect(mainnet.get(`${locale}/minting`), locale).not.toContain('REFERRAL_REWARD_ZSAT_PER_SHARE');
    }
  });
});
