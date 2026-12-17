import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { VNode } from 'preact';
import {
  MAX_CLAIM_OWNERS,
  MAX_MINT_SHARES_PER_TX,
  NETWORK_MINT_PARAMETERS,
  STATUS_DIGEST_INTERVAL_BLOCKS,
  ZSAT_PER_SHARE,
} from 'zerosats-validator/consensus/params';
import { createDocumentChapterIndex, renderDocumentMarkdown } from '../src/docs/markdown-documents';
import { DOCUMENT_LOCALES, formatDocumentValue, type DocumentLocale } from '../src/docs/document-formatting';
import { DOCUMENT_LOCALE_STRINGS } from '../src/docs/document-locale-strings';
import { BUILD_DOCUMENT_CONSTANTS, mintStagePriceRows } from '../src/docs/build-time-constants';
import { formatConstant, renderReferenceChapter } from '../src/docs/document-renderer';
import { documentLoaders } from '../src/pages/docs-loaders';
import { HomePage } from '../src/pages/HomePage';
import { mockSnapshots } from '../src/api/mock-snapshots';
import { needsNodeData } from '../src/node/page-data-gate';
import { routeWithoutLocale } from '../src/routing';
import { getMessage, loadLocale } from '../src/i18n';

const contentRoot = resolve(process.cwd(), 'content/docs');
const CHAPTER_IDS = ['abstract', 'principles', 'guide', 'design', 'minting', 'market', 'nodes', 'vouchers',
  'risks', 'reference', 'prior-art'];
const CHAPTER_NUMBERS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
const FILE_BY_ID: Record<string, string> = {
  abstract: '00-abstract', principles: '01-principles', guide: '02-user-guide', design: '03-how-it-works',
  minting: '04-minting', market: '05-market', nodes: '06-nodes', vouchers: '07-vouchers', risks: '08-risks',
  'prior-art': '10-prior-art',
};

describe('documentation chapters', () => {
  it('lists chapters 0 to 10 in order for every locale, with the reference chapter as 9', async () => {
    for (const locale of DOCUMENT_LOCALES) {
      const chapters = await createDocumentChapterIndex(locale);
      expect(chapters.map((chapter) => chapter.id)).toEqual(CHAPTER_IDS);
      expect(chapters.map((chapter) => chapter.number)).toEqual(CHAPTER_NUMBERS);
      expect(chapters.find((chapter) => chapter.id === 'reference')?.title)
        .toBe(DOCUMENT_LOCALE_STRINGS[locale].referenceTitle);
    }
  });

  it('has a loader for every chapter in every locale', () => {
    for (const locale of DOCUMENT_LOCALES) {
      expect(Object.keys(documentLoaders[locale]).sort()).toEqual([...CHAPTER_IDS].sort());
    }
  });

  it('renders every chapter of every locale without unresolved placeholders', async () => {
    for (const locale of DOCUMENT_LOCALES) {
      for (const [id, fileBase] of Object.entries(FILE_BY_ID)) {
        const source = await readFile(resolve(contentRoot, locale, `${fileBase}.md`), 'utf8');
        expect(source).toContain(`id: ${id}\n`);
        // Signet keeps every block, so it renders the most text.
        const html = renderDocumentMarkdown(source, locale, 'signet');
        expect(html, `${locale}/${id}`).not.toMatch(/\{\{(?:const|bps|table):|DOC_PLACEHOLDER/u);
      }
    }
  });

  it('keeps ASCII numeric section anchors identical across locales', async () => {
    const anchorsOf = async (locale: DocumentLocale, fileBase: string) => {
      const source = await readFile(resolve(contentRoot, locale, `${fileBase}.md`), 'utf8');
      const html = renderDocumentMarkdown(source, locale, 'signet');
      return [...html.matchAll(/<h[2-6] id="([^"]+)"/gu)].map((match) => match[1]);
    };
    for (const fileBase of Object.values(FILE_BY_ID)) {
      const english = await anchorsOf('en', fileBase);
      for (const anchor of english) expect(anchor).toMatch(/^\d+(?:-\d+)*$/u);
      for (const locale of DOCUMENT_LOCALES) expect(await anchorsOf(locale, fileBase)).toEqual(english);
    }
  });

  it('renders the build constants from the validator and the build network, never from retyped numbers', () => {
    expect(BUILD_DOCUMENT_CONSTANTS.MAX_MINT_SHARES_PER_TX).toBe(MAX_MINT_SHARES_PER_TX);
    expect(BUILD_DOCUMENT_CONSTANTS.MAX_CLAIM_OWNERS).toBe(MAX_CLAIM_OWNERS);
    expect(BUILD_DOCUMENT_CONSTANTS.STATUS_DIGEST_INTERVAL_BLOCKS).toBe(STATUS_DIGEST_INTERVAL_BLOCKS);
    expect(BUILD_DOCUMENT_CONSTANTS.UNSTAKE_DELAY_BLOCKS).toBe(2016);
    expect(BUILD_DOCUMENT_CONSTANTS.MINT_DURATION_BLOCKS).toBe(NETWORK_MINT_PARAMETERS.regtest.durationBlocks);
    const html = renderDocumentMarkdown(
      '{{const:MAX_MINT_SHARES_PER_TX}} {{const:MAX_CLAIM_OWNERS}} {{const:UNSTAKE_DELAY_BLOCKS}} '
      + '{{const:STATUS_DIGEST_INTERVAL_BLOCKS}} {{const:MINT_DURATION_BLOCKS}}',
      'en',
    );
    expect(html).toContain(`data-constant="MAX_MINT_SHARES_PER_TX">${MAX_MINT_SHARES_PER_TX}</a>`);
    expect(html).toContain('data-constant="UNSTAKE_DELAY_BLOCKS">2,016</a>');
    expect(html).toContain(`data-constant="MAX_CLAIM_OWNERS">${MAX_CLAIM_OWNERS}</a>`);
  });

  it('renders an unannounced mint start height as the locale text', () => {
    for (const locale of DOCUMENT_LOCALES) {
      expect(formatConstant(null, locale)).toBe(DOCUMENT_LOCALE_STRINGS[locale].notAnnounced);
    }
    expect(formatConstant(null, 'zh-TW')).toBe('尚未公布');
    expect(formatConstant(144, 'en')).toBe('144');
  });

  it('expands MINT_STAGE_PRICES from the stage price table, one row per stage', () => {
    const rows = mintStagePriceRows();
    expect(rows.length).toBe(NETWORK_MINT_PARAMETERS.regtest.stageUnitPricesSatsPerZsat.length);
    const prices = NETWORK_MINT_PARAMETERS.regtest.stageUnitPricesSatsPerZsat;
    rows.forEach((row, index) => {
      expect(row.stage).toBe(index + 1);
      expect(row.satsPerZsat).toBe(prices[index]);
      expect(row.satsPerShare).toBe(BigInt(prices[index]) * ZSAT_PER_SHARE);
    });
    for (const locale of DOCUMENT_LOCALES) {
      const html = renderDocumentMarkdown('| A | B | C |\n| --- | --- | --- |\n{{table:MINT_STAGE_PRICES}}', locale);
      expect((html.match(/<tr>/gu) ?? []).length).toBe(rows.length + 1);
      const first = rows[0];
      expect(html).toContain(`<td class="doc-number">${formatDocumentValue(first.satsPerZsat, locale)}</td>`);
      expect(html).toContain(`<td class="doc-number">${formatDocumentValue(first.satsPerShare, locale)}</td>`);
    }
  });

  it('writes the renderer words in every locale', () => {
    expect(renderDocumentMarkdown('## 5.1 X', 'ko')).toContain('aria-label="이 절의 링크 복사"');
    const callouts = '> [!NOTE]\n> a\n\n> [!WARNING]\n> b\n\n> [!EXAMPLE]\n> c';
    for (const locale of DOCUMENT_LOCALES) {
      const { NOTE, WARNING, EXAMPLE } = DOCUMENT_LOCALE_STRINGS[locale].callouts;
      const html = renderDocumentMarkdown(callouts, locale);
      for (const label of [NOTE, WARNING, EXAMPLE]) expect(html).toContain(`<strong>${label}</strong>`);
      const reference = renderReferenceChapter(locale, '2026-11-12', 1);
      expect(reference).toContain(DOCUMENT_LOCALE_STRINGS[locale].constantsTitle);
      expect(reference).toContain(DOCUMENT_LOCALE_STRINGS[locale].glossaryTitle);
    }
    expect(DOCUMENT_LOCALE_STRINGS['ja'].constantsTitle).toBe('9.1 定数');
    expect(DOCUMENT_LOCALE_STRINGS['vi'].glossaryTitle).toBe('9.2 Thuật ngữ');
  });

  it('sets the chapter titles in every locale dictionary', async () => {
    for (const locale of DOCUMENT_LOCALES) await loadLocale(locale);
    expect(getMessage('en', 'docs.chapter3')).toBe('How it works');
    expect(getMessage('en', 'docs.chapter8')).toBe('Risks and limits');
    expect(getMessage('en', 'docs.chapter10')).toBe('Prior art');
    for (const locale of DOCUMENT_LOCALES) {
      const chapters = await createDocumentChapterIndex(locale);
      for (const number of [1, 2, 3, 4, 6, 8, 10]) {
        expect(getMessage(locale, `docs.chapter${number}`))
          .toBe(chapters.find((chapter) => chapter.number === String(number))?.title);
      }
    }
  });
});

describe('tribute page', () => {
  it('has one quiet line under the homepage hero that links to /<locale>/tribute', async () => {
    const targets: string[] = [];
    const view = HomePage({
      api: {} as never, dataVersion: 0, locale: 'en', t: (key) => key, snapshot: mockSnapshots.mint, stage: 'mint',
      onNavigate: (page) => targets.push(page),
    }) as VNode<{ children: VNode[] }>;
    const lines = view.props.children.filter((child) => (child?.props as { class?: string } | undefined)?.class
      === 'home-tribute');
    expect(lines).toHaveLength(1);
    const link = (lines[0].props.children as VNode<{ href: string; onClick: (event: unknown) => void }>);
    expect(link.props.href).toBe('/en/tribute');
    link.props.onClick({ preventDefault: () => {} });
    expect(targets).toEqual(['tribute']);
  });

  it('is a static page that needs no node data and keeps its page name in every language', () => {
    expect(needsNodeData('tribute')).toBe(false);
    expect(routeWithoutLocale('/ja/tribute')).toBe('/tribute');
  });

  it('labels the homepage line in every locale', async () => {
    const expected: Record<string, string> = {
      en: 'Prior art →', 'zh-CN': '致敬前辈 →', 'zh-TW': '致敬前輩 →', ja: '先人たち →', ko: '앞선 이들 →',
      vi: 'Những người đi trước →',
    };
    for (const locale of DOCUMENT_LOCALES) {
      await loadLocale(locale);
      expect(getMessage(locale, 'home.tribute')).toBe(expected[locale]);
    }
  });
});
