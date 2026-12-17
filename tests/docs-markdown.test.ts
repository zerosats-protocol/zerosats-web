import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  collectDocumentConstantNames,
  createDocumentChapterIndex,
  renderDocumentMarkdown,
} from '../src/docs/markdown-documents';
import { DOCUMENT_CONSTANTS } from '../src/validator/pending-exports';
import {
  ATOMIC_PER_SHARE, ATOMIC_PER_ZSAT, MINT_TOTAL_SHARES, REFERRAL_REWARD_ATOMIC_PER_SHARE,
} from 'zerosats-validator/consensus/params';

const contentRoot = resolve(process.cwd(), 'content/docs');

describe('document Markdown rendering', () => {
  it('formats constants by locale and links them to chapter 9', () => {
    const englishHtml = renderDocumentMarkdown(
      '{{const:MAX_BUY_LOTS}} {{const:BUYER_FIXED_FEE_SATS}}',
      'en',
    );
    const chineseHtml = renderDocumentMarkdown(
      '{{const:MAX_BUY_LOTS}} {{const:BUYER_FIXED_FEE_SATS}}',
      'zh-CN',
    );

    expect(englishHtml).toContain('href="#9-MAX_BUY_LOTS" data-constant="MAX_BUY_LOTS">20</a>');
    expect(englishHtml).toContain('href="#9-BUYER_FIXED_FEE_SATS" data-constant="BUYER_FIXED_FEE_SATS">2,500</a>');
    expect(chineseHtml).toContain('href="#9-BUYER_FIXED_FEE_SATS" data-constant="BUYER_FIXED_FEE_SATS">2,500</a>');
  });

  it('renders basis points as locale-formatted percentages', () => {
    const html = renderDocumentMarkdown(
      '{{bps:REFERRER_FEE_BPS}} {{bps:MAX_LISTING_BURN_BPS}}',
      'en',
    );

    expect(html).toContain('5%');
    expect(html).toContain('50%');
  });

  it('expands the validator tick intervals into a Markdown table', () => {
    const html = renderDocumentMarkdown(
      '| Range | Step |\n| --- | --- |\n{{table:PRICE_TICK_FIXED_INTERVALS}}',
      'en',
    );

    expect(html).toContain('<td class="doc-number">1–20</td>');
    expect(html).toContain('<td class="doc-number">20–50</td>');
    expect(html).toContain('<td class="doc-number">500–1,000</td>');
  });

  it('right-aligns numeric market table cells but leaves fee recipients as text', async () => {
    const source = await readFile(resolve(contentRoot, 'en', '05-market.md'), 'utf8');
    const html = renderDocumentMarkdown(source, 'en', 'signet');

    expect(html).toContain('<td class="doc-number">1–20</td>');
    expect(html).toContain('<td class="doc-number">1</td>');
    expect(html).toContain('>5%</a> of the sale price</td>');
    expect(html).toContain('<td>The buyer\'s bound referrer; if the buyer has none, the no-referrer address (Chapter 1)</td>');
    expect(html).not.toContain('<td class="doc-number">The buyer\'s bound referrer');
  });

  it('renders latex fences as MathML without KaTeX HTML output', () => {
    const html = renderDocumentMarkdown('```latex\nx^2\n```', 'en');

    expect(html).toContain('<math xmlns="http://www.w3.org/1998/Math/MathML"');
    expect(html).toContain('<msup><mi>x</mi><mn>2</mn></msup>');
    expect(html).not.toContain('katex');
    expect(html).not.toContain('katex-html');
    expect(html).not.toContain('style=');
  });

  it('renders formula constants as formatted MathML text without constant links', () => {
    const html = renderDocumentMarkdown(
      '```latex\n\\text{fee} = {{const:VOUCHER_FEE_COVER_SATS}}\n```',
      'en',
    );
    const formulaBlock = /<div class="doc-formula"[^>]*>([\s\S]*?)<\/div>/u.exec(html)?.[0];

    expect(formulaBlock).toBeDefined();
    expect(formulaBlock).not.toContain('data-constant');
    expect(formulaBlock).toContain('<mtext>4,000</mtext>');
    expect(html).not.toMatch(/<\/div><a\b[^>]*data-constant=/u);
  });

  it('tags each formula with the nearest preceding section heading', () => {
    const html = renderDocumentMarkdown(
      '## 5.7 Burn rate\n\n```latex\nx^2\n```\n\n## 5.8 Next section\n\n```latex\ny^2\n```',
      'en',
    );

    expect(html).toContain('<div class="doc-formula" data-section="5-7">');
    expect(html).toContain('<div class="doc-formula" data-section="5-8">');
  });

  it('uses frontmatter titles for written chapter navigation in both locales', async () => {
    const englishChapters = await createDocumentChapterIndex('en');
    const chineseChapters = await createDocumentChapterIndex('zh-CN');

    expect(englishChapters.find((chapter) => chapter.number === '7')?.title)
      .toBe('Privacy vouchers');
    expect(chineseChapters.find((chapter) => chapter.number === '7')?.title)
      .toBe('隐私券');
  });

  it('labels section anchors in the document language', () => {
    const englishHtml = renderDocumentMarkdown('## 5.1 Opening', 'en');
    const chineseHtml = renderDocumentMarkdown('## 5.1 开市条件', 'zh-CN');

    expect(englishHtml).toContain('aria-label="Copy link to this section"');
    expect(chineseHtml).toContain('aria-label="复制本节链接"');
  });

  it('renders note and example callouts with localized labels', () => {
    const englishHtml = renderDocumentMarkdown('> [!NOTE]\n> Details\n\n> [!EXAMPLE]\n> Case', 'en');
    const chineseHtml = renderDocumentMarkdown('> [!NOTE]\n> 说明\n\n> [!EXAMPLE]\n> 情况', 'zh-CN');

    expect(englishHtml).toContain('<strong>Note</strong>');
    expect(englishHtml).toContain('<strong>Example</strong>');
    expect(chineseHtml).toContain('<strong>说明</strong>');
    expect(chineseHtml).toContain('<strong>示例</strong>');
  });

  it('includes each share referral reward in the exact total supply', () => {
    // The supply is every share's amount plus its referral reward, over all shares.
    const perShareAtomic = ATOMIC_PER_SHARE + REFERRAL_REWARD_ATOMIC_PER_SHARE;
    const totalZsat = BigInt(MINT_TOTAL_SHARES) * perShareAtomic / ATOMIC_PER_ZSAT;
    expect(BigInt(MINT_TOTAL_SHARES) * perShareAtomic % ATOMIC_PER_ZSAT).toBe(0n);
    expect(DOCUMENT_CONSTANTS.TOTAL_SUPPLY_ZSAT).toBe(totalZsat.toString());
  });

  it('rejects unknown constants during rendering', () => {
    expect(() => renderDocumentMarkdown('{{const:NOT_A_REAL_CONSTANT}}', 'en'))
      .toThrow('Unknown document constant: NOT_A_REAL_CONSTANT');
  });

  it('uses the same constant names in both sample locales', async () => {
    const englishNames = await documentConstantNames('en');
    const chineseNames = await documentConstantNames('zh-CN');

    expect(chineseNames).toEqual(englishNames);
  });

  it('keeps section anchors aligned between English and Chinese documents', async () => {
    for (const fileName of ['00-abstract.md', '05-market.md', '07-vouchers.md']) {
      const englishSource = await readFile(resolve(contentRoot, 'en', fileName), 'utf8');
      const chineseSource = await readFile(resolve(contentRoot, 'zh-CN', fileName), 'utf8');
      for (const network of ['mainnet', 'signet'] as const) {
        const englishAnchors = sectionAnchors(renderDocumentMarkdown(englishSource, 'en', network));
        const chineseAnchors = sectionAnchors(renderDocumentMarkdown(chineseSource, 'zh-CN', network));

        expect(chineseAnchors).toEqual(englishAnchors);
      }
    }
  });

  it('resolves every placeholder in the checked-in sample documents', async () => {
    for (const locale of ['en', 'zh-CN'] as const) {
      for (const fileName of ['00-abstract.md', '05-market.md', '07-vouchers.md']) {
        const source = await readFile(resolve(contentRoot, locale, fileName), 'utf8');
        for (const network of ['mainnet', 'signet'] as const) {
          expect(renderDocumentMarkdown(source, locale, network)).not.toMatch(/\{\{(?:const|bps|table):/u);
        }
      }
    }
  });

  it('keeps similarly prefixed constant placeholders distinct', async () => {
    const source = await readFile(resolve(contentRoot, 'en', '05-market.md'), 'utf8');
    const html = renderDocumentMarkdown(source, 'en', 'signet');

    expect(html).toContain('data-constant="PRICE_NO_BUYER_TIMEOUT_BLOCKS">36</a>');
    expect(html).toContain('data-constant="PRICE_DOWN_WINDOW_BLOCKS">144</a>');
    expect(html).toContain('data-constant="MAX_PRICE_DOWN_TICKS_PER_WINDOW">6</a>');
    expect(html).toContain('data-constant="MAX_LISTING_BURN_BPS">50%</a>');
  });
});

async function documentConstantNames(locale: 'en' | 'zh-CN'): Promise<string[]> {
  const fileNames = ['00-abstract.md', '05-market.md', '07-vouchers.md'];
  const documents = await Promise.all(fileNames.map(async (fileName) => {
    const filePath = resolve(contentRoot, locale, fileName);
    return readFile(filePath, 'utf8');
  }));
  return collectDocumentConstantNames(documents.join('\n'));
}

function sectionAnchors(html: string): string[] {
  return [...html.matchAll(/<h[2-6] id="([0-9]+(?:-[0-9]+)*)"/gu)]
    .map((match) => match[1]);
}
