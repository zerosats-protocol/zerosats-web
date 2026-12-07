// Prints every character the docs formulas render to, for scripts/subset-math-font.py. Formulas are rendered with
// KaTeX to MathML like src/docs/document-renderer.ts; constant placeholders become digits and number punctuation.
// Chromium draws a single-letter <mi> in mathematical italic, so those letters are added as U+1D434... as well.
import { readdirSync, readFileSync } from 'node:fs';
import katex from 'katex';

const MATH_ITALIC_CAPITAL_A = 0x1D434;
const MATH_ITALIC_SMALL_A = 0x1D44E;
// Mathematical italic small h is the older U+210E (Planck constant).
const MATH_ITALIC_SMALL_H = 'ℎ';
const PLACEHOLDER_TEXT = '\\text{0123456789.,\\%}';

function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-f]+);/giu, (_entity, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&amp;/gu, '&');
}

function mathItalic(letter) {
  const code = letter.codePointAt(0);
  if (code >= 0x41 && code <= 0x5A) return String.fromCodePoint(MATH_ITALIC_CAPITAL_A + code - 0x41);
  if (letter === 'h') return MATH_ITALIC_SMALL_H;
  if (code >= 0x61 && code <= 0x7A) return String.fromCodePoint(MATH_ITALIC_SMALL_A + code - 0x61);
  return null;
}

const characters = new Set();
for (const locale of readdirSync('content/docs')) {
  for (const file of readdirSync(`content/docs/${locale}`)) {
    const markdown = readFileSync(`content/docs/${locale}/${file}`, 'utf8');
    for (const [, formula] of markdown.matchAll(/```latex\r?\n([\s\S]*?)\r?\n```/gu)) {
      const filled = formula.replace(/\{\{(?:const|bps):[A-Z][A-Z0-9_]*\}\}/gu, PLACEHOLDER_TEXT);
      const mathml = katex.renderToString(filled, { displayMode: true, output: 'mathml' })
        .replace(/<annotation[\s\S]*?<\/annotation>/gu, '');
      for (const [, letter] of mathml.matchAll(/<mi>([A-Za-z])<\/mi>/gu)) characters.add(mathItalic(letter));
      for (const character of decodeEntities(mathml.replace(/<[^>]+>/gu, ''))) characters.add(character);
    }
  }
}
process.stdout.write([...characters].sort().join(''));
