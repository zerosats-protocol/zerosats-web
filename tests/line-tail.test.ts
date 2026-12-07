import { describe, expect, it } from 'vitest';
import { splitTextTail, wrapLineTailMarkup } from '../src/text/line-tail';
import { addDocumentLineTails, wrapDocumentTables } from '../src/text/document-line-tail';

describe('splitTextTail', () => {
  it('wraps exactly four Chinese characters and their trailing punctuation', () => {
    expect(splitTextTail('这是末尾四字。', 'zh-CN'))
      .toEqual({ before: '这是', tail: '末尾四字。' });
  });

  it('uses the entire short paragraph when it has fewer than four CJK characters', () => {
    expect(splitTextTail('三字尾', 'zh-CN'))
      .toEqual({ before: '', tail: '三字尾' });
  });

  it('keeps punctuation after the final four CJK characters in the tail', () => {
    expect(splitTextTail('前文后接末尾四字！', 'ja'))
      .toEqual({ before: '前文后接', tail: '末尾四字！' });
  });

  it('wraps the final two words for Korean and Latin text', () => {
    expect(splitTextTail('앞 문장 마지막 두 단어.', 'ko'))
      .toEqual({ before: '앞 문장 마지막 ', tail: '두 단어.' });
    expect(splitTextTail('A longer paragraph ends here.', 'en'))
      .toEqual({ before: 'A longer ', tail: 'paragraph ends here.' });
  });

  it('extends a short English tail to at least sixteen characters', () => {
    expect(splitTextTail('The opening stages make it easier to check it.', 'en'))
      .toEqual({ before: 'The opening stages make it ', tail: 'easier to check it.' });
  });

  it('keeps a Vietnamese tail of exactly sixteen characters at two words', () => {
    expect(splitTextTail('Việc đúc qua nhiều giai đoạn.', 'vi'))
      .toEqual({ before: 'Việc đúc qua ', tail: 'nhiều giai đoạn.' });
  });

  it('extends a fifteen-character Vietnamese tail by one word', () => {
    expect(splitTextTail('Giá tăng dần theo giai đoạn.', 'vi'))
      .toEqual({ before: 'Giá tăng ', tail: 'dần theo giai đoạn.' });
  });

  it('wraps a Vietnamese paragraph tail of at least sixteen characters in documents', () => {
    expect(wrapLineTailMarkup('Ai giữ bao nhiêu ZSAT thì chỉ người nắm giữ biết.', 'vi'))
      .toBe('Ai giữ bao nhiêu ZSAT thì chỉ <span class="line-tail">người nắm giữ biết.</span>');
  });

  it('leaves a paragraph ending in code unchanged', () => {
    expect(wrapLineTailMarkup('A longer paragraph ends in <code>code</code>', 'en'))
      .toBe('A longer paragraph ends in <code>code</code>');
  });

  it('wraps the final words inside a strong element', () => {
    expect(wrapLineTailMarkup('An example ends with <strong>check it.</strong>', 'en'))
      .toBe('An example <span class="line-tail">ends with <strong>check it.</strong></span>');
  });

  it('leaves a paragraph ending in a link unchanged', () => {
    expect(wrapLineTailMarkup('A longer paragraph ends in <a href="#">a link</a>', 'en'))
      .toBe('A longer paragraph ends in <a href="#">a link</a>');
  });

  it('wraps document tables in a horizontal scroll container', () => {
    expect(wrapDocumentTables('<table><tbody><tr><td>Paid by</td></tr></tbody></table>'))
      .toBe('<div class="docs-table-scroll"><table><tbody><tr><td>Paid by</td></tr></tbody></table></div>');
  });

  it('leaves nested list markup unchanged', () => {
    const html = '<ul><li>Outer<ul><li>Inner item</li></ul></li></ul>';
    expect(addDocumentLineTails(html, 'en')).toBe(html);
  });

  it('adds a tail to a paragraph inside a list item only once', () => {
    expect(addDocumentLineTails('<ul><li><p>前文末尾四字。</p></li></ul>', 'zh-CN'))
      .toBe('<ul><li><p>前文<span class="line-tail">末尾四字。</span></p></li></ul>');
  });
});
