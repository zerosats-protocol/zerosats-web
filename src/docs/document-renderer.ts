import MarkdownIt from 'markdown-it';
import katex from 'katex';
import glossaryData from '../i18n/glossary.json';
import { GLOSSARY_SECTION_ID } from './glossary-anchor';
import {
  ANCHOR_REFUND_SATS_PER_SHARE,
  BUYER_FIXED_FEE_SATS,
  EMERGENCY_THRESHOLD_BPS,
  GENESIS_RULE_VERSION,
  MAX_BUY_LOTS,
  MAX_LIST_LOTS,
  MIN_BUY_TOTAL_SATS,
  MIN_LOT_PRICE_SATS,
  MIN_VALID_NODES_TO_LOCK_IN,
  MAX_PRICE_DOWN_TICKS_PER_WINDOW,
  NODE_FEE_BPS,
  NORMAL_THRESHOLD_BPS,
  PRICE_DOWN_WINDOW_BLOCKS,
  PRICE_EVAL_INTERVAL_BLOCKS,
  PRICE_MIN_SALES_FOR_ADJUSTMENT,
  PRICE_NO_BUYER_TIMEOUT_BLOCKS,
  PRICE_TICK_FIXED_INTERVALS,
  REFERRER_FEE_BPS,
  UPGRADE_GUARDIAN_BLOCKS_AFTER_SOLD_OUT,
  UPGRADE_GUARDIAN_MAX_BLOCKS_FROM_START,
  VOUCHER_FEE_COVER_SATS,
  VOUCHER_PRICE_SATS,
  VOUCHERS_PER_MINT,
  type ZsatNetwork,
} from 'zerosats-validator/consensus/params';
import { DOCUMENT_CONSTANTS } from '../validator/pending-exports';
import { marketParameters } from '../node/network-params';
import { BUILD_DOCUMENT_CONSTANTS, mintStagePriceRows, type DocumentConstantValue } from './build-time-constants';
import { DOCUMENT_LOCALE_STRINGS } from './document-locale-strings';
import {
  escapeAttribute,
  escapeHtml,
  formatDocumentValue,
  formatPercent,
  type DocumentLocale,
} from './document-formatting';
import { markNumericTableCells } from './document-numeric-cells';
import { removeFrontmatter } from './document-frontmatter';
import { hasNetworkBlocks, selectNetworkBlocks } from './document-network-blocks';
import { addDocumentLineTails, wrapDocumentTables } from '../text/document-line-tail';

export type { DocumentLocale } from './document-formatting';

const markdown = new MarkdownIt({ html: false, linkify: false, typographer: false });
const currentMarketParameters = marketParameters();
const constantPattern = /\{\{const:([A-Z][A-Z0-9_]*)\}\}/g;
const bpsPattern = /\{\{bps:([A-Z][A-Z0-9_]*)\}\}/g;
const tablePattern = /\{\{table:([A-Z][A-Z0-9_]*)\}\}/g;
const supportedConstants: Readonly<Record<string, DocumentConstantValue>> = Object.freeze({
  ...DOCUMENT_CONSTANTS,
  ...BUILD_DOCUMENT_CONSTANTS,
  ANCHOR_REFUND_SATS_PER_SHARE,
  BUYER_FIXED_FEE_SATS,
  // Upgrade rule v3 (docs 8.8): the guardian period and the lock-in rule after it, as the mainnet and signet
  // upgrade parameters use them.
  EMERGENCY_THRESHOLD_BPS,
  GENESIS_RULE_VERSION,
  MAX_BUY_LOTS,
  MAX_LIST_LOTS,
  MIN_VALID_NODES_TO_LOCK_IN,
  NORMAL_THRESHOLD_BPS,
  UPGRADE_GUARDIAN_BLOCKS_AFTER_SOLD_OUT,
  UPGRADE_GUARDIAN_MAX_BLOCKS_FROM_START,
  MARKET_OPEN_FALLBACK_DELAY_BLOCKS: currentMarketParameters.openFallbackDelayBlocks,
  MIN_BUY_TOTAL_SATS,
  MIN_LOT_PRICE_SATS,
  MIN_VALID_NODES_TO_OPEN: currentMarketParameters.minimumNodes,
  MIN_VALID_NODES_TO_OPEN_AFTER_FALLBACK: currentMarketParameters.fallbackMinimumNodes,
  NODE_FEE_BPS,
  OPEN_WARMUP_BLOCKS: currentMarketParameters.marketWarmupBlocks,
  PRICE_DOWN_WINDOW_BLOCKS,
  PRICE_EVAL_INTERVAL_BLOCKS,
  MAX_PRICE_DOWN_TICKS_PER_WINDOW,
  PRICE_MIN_SALES_FOR_ADJUSTMENT,
  PRICE_NO_BUYER_TIMEOUT_BLOCKS,
  REFERRER_FEE_BPS,
  VOUCHER_FEE_COVER_SATS,
  VOUCHER_PRICE_SATS,
  VOUCHERS_PER_MINT,
});
export function collectDocumentConstantNames(markdownText: string): string[] {
  const names = new Set<string>();
  for (const match of markdownText.matchAll(/\{\{(?:const|bps):([A-Z][A-Z0-9_]*)\}\}/g)) {
    names.add(match[1]);
  }
  return [...names].sort();
}

// network chooses the network blocks (document-network-blocks.ts); text with such a block cannot render without it.
export function renderDocumentMarkdown(markdownText: string, locale: DocumentLocale, network?: ZsatNetwork): string {
  const withoutFrontmatter = markdownText.startsWith('---\n') || markdownText.startsWith('---\r\n')
    ? removeFrontmatter(markdownText).body
    : markdownText;
  if (network === undefined && hasNetworkBlocks(withoutFrontmatter)) {
    throw new TypeError('documentation with a network block needs the build network');
  }
  const body = network === undefined ? withoutFrontmatter : selectNetworkBlocks(withoutFrontmatter, network);
  const replacements = new Map<string, { html: string; text: string }>();
  let source = renderLatexFences(body, locale, replacements);
  source = replaceCalloutLabels(source, locale);
  source = expandTables(source, locale);
  source = replaceConstantAndBpsPlaceholders(source, locale, replacements);
  const renderedHtml = markdown.render(source);
  const withReplacedTokens = replacePlaceholderTokens(renderedHtml, replacements);
  const withLineTails = addDocumentLineTails(withReplacedTokens, locale);
  const anchoredHtml = addAnchorIds(withLineTails, locale);
  return wrapDocumentTables(markNumericTableCells(addFormulaSectionIds(anchoredHtml)));
}

// genesisRuleVersion is the build network's (genesis-rule-version.ts): the exported constant is the test networks'.
export function renderReferenceChapter(
  locale: DocumentLocale, updatedDate: string, genesisRuleVersion: number,
): string {
  const { referenceTitle: title, constantsTitle, glossaryTitle, constantLabel, valueLabel }
    = DOCUMENT_LOCALE_STRINGS[locale];
  const constants = { ...supportedConstants, GENESIS_RULE_VERSION: genesisRuleVersion };
  const constantsRows = Object.entries(constants).map(([name, value]) => {
    return `<tr id="9-${escapeAttribute(name)}"><th scope="row">${escapeHtml(name)}</th>`
      + `<td class="doc-number">${escapeHtml(formatConstant(value, locale))}</td></tr>`;
  }).join('');
  const definitions = (glossaryData as { definitions: Record<string, {
    label: Record<string, string>;
    description: Record<string, string>;
  }> }).definitions;
  const glossaryRows = Object.entries(definitions).map(([key, definition]) => {
    const term = definition.label[locale] ?? definition.label.en ?? key;
    const description = definition.description[locale] ?? definition.description.en ?? '';
    return `<div><dt>${escapeHtml(term)}</dt><dd>${escapeHtml(description)}</dd></div>`;
  }).join('');
  const html = `<article data-doc-id="reference" data-doc-number="9" `
    + `data-rule-version="${genesisRuleVersion}" data-updated="${escapeAttribute(updatedDate)}" `
    + `lang="${locale}"><h1 id="9">9 ${title}</h1><h2 id="9-1">${constantsTitle}</h2>`
    + `<table class="doc-constants"><thead><tr><th>${constantLabel}</th><th>${valueLabel}</th></tr></thead>`
    + `<tbody>${constantsRows}</tbody></table><section id="${GLOSSARY_SECTION_ID}" class="docs-glossary">`
    + `<h2>${glossaryTitle}</h2><dl>${glossaryRows}</dl></section></article>`;
  return wrapDocumentTables(html);
}

export function referenceChapterTitle(locale: DocumentLocale): string {
  return DOCUMENT_LOCALE_STRINGS[locale].referenceTitle;
}

function renderLatexFences(
  source: string,
  locale: DocumentLocale,
  replacements: Map<string, { html: string; text: string }>,
): string {
  let tokenIndex = replacements.size;
  return source.replace(/```latex\r?\n([\s\S]*?)\r?\n```/gu, (_fence, formula: string) => {
    let transformedFormula = formula;
    const formulaPlaceholders = /\{\{(const|bps):([A-Z][A-Z0-9_]*)\}\}/gu;
    for (const match of formula.matchAll(formulaPlaceholders)) {
      const [, kind, name] = match;
      const value = getConstant(name);
      if (kind === 'bps' && typeof value !== 'number' && typeof value !== 'bigint') {
        throw new TypeError(`Basis-point constant must be numeric: ${name}`);
      }
      const formattedValue = kind === 'bps'
        ? formatPercent(Number(value), locale)
        : formatConstant(value, locale);
      const mathText = formattedValue.replaceAll('%', '\\%');
      transformedFormula = transformedFormula.replace(match[0], `\\text{${mathText}}`);
    }
    const mathml = katex.renderToString(transformedFormula, {
      displayMode: true,
      output: 'mathml',
      throwOnError: true,
    }).replace('<span class="katex">', '').replace('</span>', '');
    const token = placeholderToken(tokenIndex);
    tokenIndex += 1;
    replacements.set(token, { html: `<div class="doc-formula">${mathml}</div>`, text: formula });
    return token;
  });
}

function replaceCalloutLabels(source: string, locale: DocumentLocale): string {
  const labels = DOCUMENT_LOCALE_STRINGS[locale].callouts;
  return source.replace(/^> \[!(NOTE|WARNING|EXAMPLE)\]\s*$/gmu, (_match, type: 'NOTE' | 'WARNING' | 'EXAMPLE') => {
    return `> **${labels[type]}**`;
  });
}

function replaceConstantAndBpsPlaceholders(
  source: string,
  locale: DocumentLocale,
  replacements: Map<string, { html: string; text: string }>,
): string {
  let tokenIndex = replacements.size;
  let transformedSource = source.replace(constantPattern, (_placeholder, name: string) => {
    const formattedValue = formatConstant(getConstant(name), locale);
    const token = placeholderToken(tokenIndex);
    tokenIndex += 1;
    replacements.set(token, { html: constantLink(name, formattedValue), text: formattedValue });
    return token;
  });
  transformedSource = transformedSource.replace(bpsPattern, (_placeholder, name: string) => {
    const value = getConstant(name);
    if (typeof value !== 'number' && typeof value !== 'bigint') {
      throw new TypeError(`Basis-point constant must be numeric: ${name}`);
    }
    const formattedValue = formatPercent(Number(value), locale);
    const token = placeholderToken(tokenIndex);
    tokenIndex += 1;
    replacements.set(token, { html: constantLink(name, formattedValue), text: formattedValue });
    return token;
  });
  return transformedSource;
}

function replacePlaceholderTokens(
  html: string,
  replacements: Map<string, { html: string; text: string }>,
): string {
  const blocks = html.split(/(<pre\b[^>]*>[\s\S]*?<\/pre>)/gu);
  return blocks.map((block, index) => {
    const inCodeBlock = index % 2 === 1;
    let result = block;
    for (const [token, replacement] of replacements) {
      if (replacement.html.startsWith('<div class="doc-formula">')) {
        result = result.replace(`<p>${token}</p>`, replacement.html);
      }
      result = result.replaceAll(token, inCodeBlock ? escapeHtml(replacement.text) : replacement.html);
    }
    return result;
  }).join('');
}

function expandTables(source: string, locale: DocumentLocale): string {
  return source.replace(tablePattern, (_placeholder, name: string) => {
    if (name === 'MINT_STAGE_PRICES') {
      return mintStagePriceRows().map((row) => {
        const stage = formatDocumentValue(row.stage, locale);
        const satsPerZsat = formatDocumentValue(row.satsPerZsat, locale);
        const satsPerShare = formatDocumentValue(row.satsPerShare, locale);
        return `| ${stage} | ${satsPerZsat} | ${satsPerShare} |`;
      }).join('\n');
    }
    if (name !== 'PRICE_TICK_FIXED_INTERVALS') {
      throw new Error(`Unknown document table: ${name}`);
    }
    return PRICE_TICK_FIXED_INTERVALS.map((interval) => {
      const start = formatDocumentValue(interval.start, locale);
      const end = formatDocumentValue(interval.end, locale);
      const step = formatDocumentValue(interval.step, locale);
      return `| ${start}–${end} | ${step} |`;
    }).join('\n');
  });
}

function addAnchorIds(html: string, locale: DocumentLocale): string {
  return html.replace(/<h([1-6])>([\s\S]*?)<\/h\1>/gu, (heading, level: string, content: string) => {
    const text = content.replace(/<[^>]*>/gu, '');
    const sectionNumber = /^(\d+(?:\.\d+)*)\b/u.exec(text)?.[1];
    if (sectionNumber === undefined) return heading;
    const anchor = sectionNumber.replaceAll('.', '-');
    const label = DOCUMENT_LOCALE_STRINGS[locale].anchorLabel;
    return `<h${level} id="${anchor}">${content}<a class="heading-anchor" href="#${anchor}" `
      + `aria-label="${label}">#</a></h${level}>`;
  });
}

function addFormulaSectionIds(html: string): string {
  let currentSectionId = '';
  return html.replace(
    /<h2\b[^>]*\bid="([^"]+)"[^>]*>|<div class="doc-formula">/gu,
    (match, sectionId: string | undefined) => {
      if (sectionId !== undefined) {
        currentSectionId = sectionId;
        return match;
      }
      if (!currentSectionId) return match;
      return `<div class="doc-formula" data-section="${escapeAttribute(currentSectionId)}">`;
    },
  );
}

function constantLink(name: string, formattedValue: string): string {
  return `<a href="#9-${name}" data-constant="${name}">${escapeHtml(formattedValue)}</a>`;
}

function placeholderToken(tokenIndex: number): string {
  return `DOC_PLACEHOLDER_${tokenIndex}_END`;
}

export function formatConstant(value: DocumentConstantValue, locale: DocumentLocale): string {
  return value === null ? DOCUMENT_LOCALE_STRINGS[locale].notAnnounced : formatDocumentValue(value, locale);
}

function getConstant(name: string): DocumentConstantValue {
  if (!(name in supportedConstants)) {
    throw new Error(`Unknown document constant: ${name}`);
  }
  return supportedConstants[name];
}

