const MARK_OR_SPACE = /[\p{P}\p{S}\s]/u;
const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*(?:-[\p{L}\p{N}]+)*/gu;
// English and Vietnamese words are short (a Vietnamese word is one syllable), so a two-word tail can still leave a last
// line under a fifth of the column (check:orphans short-line); their tail grows to at least this many characters.
const MIN_WORD_TAIL_CHARACTERS = 16;

export interface TextSegments {
  readonly before: string;
  readonly tail: string;
}

interface MarkupPart {
  readonly token: string;
  readonly start: number;
  readonly end: number;
  readonly isTag: boolean;
  readonly textStart: number;
}

interface MarkupParts {
  readonly parts: MarkupPart[];
  readonly text: string;
}

interface MarkupInsertion {
  start: number;
  end: number;
}

export function splitTextTail(text: string, locale: string): TextSegments {
  const tailStart = usesCharacterTail(locale)
    ? findCharacterTailStart(text)
    : findWordTailStart(text, usesLongWordTail(locale) ? MIN_WORD_TAIL_CHARACTERS : 0);
  return { before: text.slice(0, tailStart), tail: text.slice(tailStart) };
}

export function wrapLineTailMarkup(markup: string, locale: string): string {
  if (endsWithSkippedMarkup(markup)) return markup;
  const markupParts = getMarkupParts(markup);
  if (!/[\p{L}\p{N}\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/u.test(markupParts.text)) {
    return markup;
  }
  const tailStart = splitTextTail(markupParts.text, locale).before.length;
  const insertion = findMarkupInsertion(markupParts, tailStart);
  if (!insertion) return markup;
  return `${markup.slice(0, insertion.start)}<span class="line-tail">`
    + `${markup.slice(insertion.start, insertion.end)}</span>${markup.slice(insertion.end)}`;
}

function endsWithSkippedMarkup(markup: string): boolean {
  return /<\/(?:a|code|math)>\s*$/u.test(markup)
    || /<div\b[^>]*class="[^"]*doc-formula[^"]*"[^>]*>[\s\S]*<\/div>\s*$/u.test(markup);
}

function getMarkupParts(markup: string): MarkupParts {
  const parts: MarkupPart[] = [];
  let text = '';
  for (const match of markup.matchAll(/<[^>]*>|[^<]+/gu)) {
    const token = match[0];
    const start = match.index ?? 0;
    const isTag = token.startsWith('<');
    parts.push({ token, start, end: start + token.length, isTag, textStart: text.length });
    if (!isTag) text += token;
  }
  return { parts, text };
}

function findMarkupInsertion(markupParts: MarkupParts, textOffset: number): MarkupInsertion | null {
  const openTags: Array<{ name: string; start: number }> = [];
  let insertion: MarkupInsertion | null = null;
  for (const part of markupParts.parts) {
    if (!part.isTag) {
      if (textOffset >= part.textStart && textOffset <= part.textStart + part.token.length) {
        const start = part.start + textOffset - part.textStart;
        insertion = { start, end: start };
        break;
      }
      continue;
    }
    updateOpenTags(openTags, part.token, part.start);
  }
  if (!insertion) return null;
  if (openTags.length > 0) insertion.start = openTags[0].start;
  insertion.end = markupParts.parts.at(-1)?.end ?? insertion.start;
  return insertion;
}

function updateOpenTags(openTags: Array<{ name: string; start: number }>, token: string, start: number): void {
  const tagName = /^<\/?(strong|em|b|i|u|s|del|mark)>$/u.exec(token)?.[1];
  if (!tagName) return;
  if (token.startsWith('</')) {
    for (let index = openTags.length - 1; index >= 0; index -= 1) {
      if (openTags[index].name !== tagName) continue;
      openTags.splice(index, 1);
      return;
    }
    return;
  }
  openTags.push({ name: tagName, start });
}

function usesLongWordTail(locale: string): boolean {
  return locale.startsWith('en') || locale === 'vi';
}

function usesCharacterTail(locale: string): boolean {
  return locale.startsWith('zh') || locale === 'ja';
}

function findCharacterTailStart(text: string): number {
  const characters: Array<{ character: string; index: number }> = [];
  let offset = 0;
  for (const character of text) {
    characters.push({ character, index: offset });
    offset += character.length;
  }
  let characterCount = 0;
  for (let index = characters.length - 1; index >= 0; index -= 1) {
    const character = characters[index].character;
    if (!MARK_OR_SPACE.test(character)) characterCount += 1;
    if (characterCount === 4) return characters[index].index;
  }
  return 0;
}

function findWordTailStart(text: string, minimumCharacters: number): number {
  const words = [...text.matchAll(WORD)];
  if (words.length < 2) return 0;
  let tailWordIndex = words.length - 2;
  while (tailWordIndex > 0
    && text.length - (words[tailWordIndex].index ?? 0) < minimumCharacters) {
    tailWordIndex -= 1;
  }
  return words[tailWordIndex].index ?? 0;
}
