import type { DocumentLocale } from '../docs/document-formatting';
import { wrapLineTailMarkup } from './line-tail';

interface ListItemMarkup {
  readonly start: number;
  readonly end: number;
  readonly contentStart: number;
  readonly depth: number;
}

const BLOCK_CONTENT = /<\/?(?:p|ul|ol|div|table|blockquote|pre)\b/iu;
const LIST_TAG = /<\/?(ul|ol|li)\b[^>]*>/giu;

export function addDocumentLineTails(html: string, locale: DocumentLocale): string {
  const withParagraphTails = html.replace(/<p\b([^>]*)>([\s\S]*?)<\/p>/gu, (
    _block,
    attributes: string,
    content: string,
  ) => `<p${attributes}>${wrapLineTailMarkup(content, locale)}</p>`);
  return addSimpleListItemTails(withParagraphTails, locale);
}

function addSimpleListItemTails(html: string, locale: DocumentLocale): string {
  const items = findListItems(html);
  let result = html;
  for (const item of items.reverse()) {
    const content = html.slice(item.contentStart, item.end - '</li>'.length);
    if (item.depth !== 1 || BLOCK_CONTENT.test(content)) continue;
    const attributes = html.slice(item.start + '<li'.length, item.contentStart - 1);
    result = result.slice(0, item.start) + `<li${attributes}>${wrapLineTailMarkup(content, locale)}</li>`
      + result.slice(item.end);
  }
  return result;
}

function findListItems(html: string): ListItemMarkup[] {
  const openItems: Array<{ start: number; contentStart: number; depth: number }> = [];
  const items: ListItemMarkup[] = [];
  let listDepth = 0;
  for (const match of html.matchAll(LIST_TAG)) {
    const tagName = match[1].toLowerCase();
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const isClosing = match[0].startsWith('</');
    if (tagName === 'li') {
      if (!isClosing) {
        openItems.push({ start, contentStart: end, depth: listDepth });
      } else {
        const item = openItems.pop();
        if (item) items.push({ ...item, end });
      }
    } else if (isClosing) {
      listDepth = Math.max(0, listDepth - 1);
    } else {
      listDepth += 1;
    }
  }
  return items;
}

export function wrapDocumentTables(html: string): string {
  return html.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gu, (table) => (
    `<div class="docs-table-scroll">${table}</div>`
  ));
}
