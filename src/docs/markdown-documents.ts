import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { readDocumentCommitDate } from './document-commit-date';
import { removeFrontmatter } from './document-frontmatter';
import { DOCUMENT_LOCALES, isDocumentLocale } from './document-formatting';
import { genesisRuleVersionFor } from './genesis-rule-version';
import {
  collectDocumentConstantNames,
  renderDocumentMarkdown,
  referenceChapterTitle,
  renderReferenceChapter,
  type DocumentLocale,
} from './document-renderer';

export { collectDocumentConstantNames, renderDocumentMarkdown };
export type { DocumentLocale } from './document-renderer';

export interface DocumentChapterIndexEntry {
  readonly id: string;
  readonly number: string;
  readonly title: string;
}

const virtualModulePrefix = 'virtual:zerosats-docs/';
const resolvedVirtualModulePrefix = `\0${virtualModulePrefix}`;
const fileBaseByDocumentId: Readonly<Record<string, string>> = Object.freeze({
  abstract: '00-abstract',
  principles: '01-principles',
  guide: '02-user-guide',
  design: '03-how-it-works',
  minting: '04-minting',
  market: '05-market',
  nodes: '06-nodes',
  vouchers: '07-vouchers',
  risks: '08-risks',
  reference: '09-reference',
  'prior-art': '10-prior-art',
});
const latestDocumentCommitDate = readDocumentCommitDate(process.cwd());

interface GeneratedDocument {
  readonly html: string;
  readonly metadata: {
    readonly documentId: string;
    readonly chapterNumber: number;
    readonly ruleVersion: string;
    readonly updatedDate: string;
  };
}

// network is the build's (vite.config.ts): it decides whether the signet-only blocks stay in the chapters.
export function createDocsMarkdownPlugin(network: ZsatNetwork): Plugin {
  return {
    name: 'zerosats-docs-markdown',
    resolveId(source) {
      if (!source.startsWith(virtualModulePrefix)) return null;
      if (source === `${virtualModulePrefix}index`) {
        return `\0${source}`;
      }
      const documentPath = source.slice(virtualModulePrefix.length).split('/');
      if (documentPath.length !== 2 || !isDocumentLocale(documentPath[0])) return null;
      if (!(documentPath[1] in fileBaseByDocumentId)) return null;
      return `\0${source}`;
    },
    async load(id) {
      if (!id.startsWith(resolvedVirtualModulePrefix)) return null;
      if (id === `${resolvedVirtualModulePrefix}index`) {
        const chapterIndex = Object.fromEntries(await Promise.all(DOCUMENT_LOCALES.map(
          async (locale) => [locale, await createDocumentChapterIndex(locale)] as const,
        )));
        return [
          `export const chapterIndex = ${JSON.stringify(chapterIndex)};`,
          'export default chapterIndex;',
        ].join('\n');
      }
      const [locale, documentId] = id.slice(resolvedVirtualModulePrefix.length).split('/');
      if (!isDocumentLocale(locale) || !(documentId in fileBaseByDocumentId)) {
        throw new Error(`Unknown virtual documentation module: ${id.replaceAll('\0', '')}`);
      }
      const generatedDocument = await generateDocument(locale, documentId, network);
      return [
        `export const html = ${JSON.stringify(generatedDocument.html)};`,
        `export const metadata = ${JSON.stringify(generatedDocument.metadata)};`,
        'export default { html, metadata };',
      ].join('\n');
    },
  };
}

export async function createDocumentChapterIndex(
  locale: DocumentLocale,
): Promise<readonly DocumentChapterIndexEntry[]> {
  const markdownEntries = await Promise.all(Object.entries(fileBaseByDocumentId)
    .filter(([documentId]) => documentId !== 'reference')
    .map(async ([, fileBase]) => {
      return removeFrontmatter(await readDocumentSource(locale, fileBase)).frontmatter;
    }));
  return [
    ...markdownEntries,
    { id: 'reference', number: '9', title: referenceChapterTitle(locale) },
  ].sort((left, right) => Number(left.number) - Number(right.number));
}

async function generateDocument(
  locale: DocumentLocale,
  documentId: string,
  network: ZsatNetwork,
): Promise<GeneratedDocument> {
  const chapterNumber = chapterNumberForId(documentId);
  const fileBase = fileBaseByDocumentId[documentId];
  const ruleVersion = await genesisRuleVersionFor(network);
  const html = documentId === 'reference'
    ? renderReferenceChapter(locale, latestDocumentCommitDate, ruleVersion)
    : await renderMarkdownFile(locale, fileBase, network, ruleVersion);
  return {
    html,
    metadata: {
      documentId,
      chapterNumber,
      ruleVersion: String(ruleVersion),
      updatedDate: latestDocumentCommitDate,
    },
  };
}

// A chapter a locale has not been written for falls back to its English text.
async function readDocumentSource(locale: DocumentLocale, fileBase: string): Promise<string> {
  const sourcePath = path.resolve(process.cwd(), 'content/docs', locale, `${fileBase}.md`);
  try {
    return await readFile(sourcePath, 'utf8');
  } catch (error) {
    if (locale === 'en' || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return readDocumentSource('en', fileBase);
  }
}

async function renderMarkdownFile(
  locale: DocumentLocale, fileBase: string, network: ZsatNetwork, ruleVersion: number,
): Promise<string> {
  const source = await readDocumentSource(locale, fileBase);
  const { frontmatter, body } = removeFrontmatter(source);
  const numberedTitle = `${frontmatter.number} ${frontmatter.title}`;
  return `<article data-doc-id="${escapeAttribute(frontmatter.id)}" `
    + `data-doc-number="${escapeAttribute(frontmatter.number)}" `
    + `data-rule-version="${ruleVersion}" `
    + `data-updated="${latestDocumentCommitDate}" lang="${locale}">`
    + `<h1 id="${escapeAttribute(frontmatter.number)}">${escapeHtml(numberedTitle)}</h1>`
    + `${renderDocumentMarkdown(body, locale, network)}</article>`;
}

function chapterNumberForId(documentId: string): number {
  const chapterNumbers: Readonly<Record<string, number>> = {
    abstract: 0,
    principles: 1,
    guide: 2,
    design: 3,
    minting: 4,
    market: 5,
    nodes: 6,
    vouchers: 7,
    risks: 8,
    reference: 9,
    'prior-art': 10,
  };
  return chapterNumbers[documentId];
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replaceAll('"', '&quot;');
}
