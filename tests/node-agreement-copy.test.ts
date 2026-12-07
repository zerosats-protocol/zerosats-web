import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { findAgreedRoot } from '../src/api/node-pool';
import { DOCUMENT_LOCALES } from '../src/docs/document-formatting';
import { getMessage, loadLocale } from '../src/i18n';

const contentRoot = resolve(process.cwd(), 'content/docs');

async function section35(locale: string): Promise<string> {
  const chapter = await readFile(resolve(contentRoot, locale, '03-how-it-works.md'), 'utf8');
  return chapter.slice(chapter.indexOf('## 3.5'), chapter.indexOf('## 3.6'));
}

// Retest P4 (2026-11-22): the home page said "two thirds of the nodes it asks", docs 3.5 said the wallet follows the
// project's node without a "clear majority". The wallet's rule is findAgreedRoot over the nodes that answered.
describe('the node agreement rule on the home page and in docs 3.5', () => {
  it('is findAgreedRoot: at least two thirds of the nodes that answered, no node preferred', () => {
    expect(findAgreedRoot(['a'])).toBe('a');
    expect(findAgreedRoot(['a', 'b'])).toBeUndefined();
    expect(findAgreedRoot(['a', 'a', 'b'])).toBe('a');
    expect(findAgreedRoot(['a', 'a', 'b', 'b'])).toBeUndefined();
    expect(findAgreedRoot(['a', 'a', 'a', 'b'])).toBe('a');
    expect(findAgreedRoot([null, null])).toBeNull();
  });

  it('is stated that way on the home page in English and Chinese', async () => {
    await loadLocale('zh-CN');
    expect(getMessage('en', 'home.nodesBody')).toBe('Staked nodes publish the state they computed to Bitcoin. Your '
      + 'wallet relies on a state only when at least two thirds of the nodes that answer report it.');
    expect(getMessage('zh-CN', 'home.nodesBody'))
      .toBe('质押节点把各自算出的状态公布到比特币上。只有应答的节点中至少三分之二报告同一个状态时，你的钱包才采用它。');
  });

  it('is stated that way in docs 3.5, which no longer gives the project node a launch preference', async () => {
    const english = await section35('en');
    expect(english).toContain('Nodes that do not answer are not counted. A root is agreed when at least two thirds of '
      + 'the nodes that answered report it');
    expect(english).toContain('No node is preferred, the project\'s own included.');
    expect((await section35('zh-CN'))).toContain('应答节点中至少三分之二报告同一个状态根时，这个状态根才算公认');
    for (const locale of DOCUMENT_LOCALES) {
      const section = await section35(locale);
      expect(section).not.toContain('MIN_VALID_NODES_TO_OPEN');
      const principles = await readFile(resolve(contentRoot, locale, '01-principles.md'), 'utf8');
      expect(principles.slice(principles.indexOf('> [!NOTE]'))).not.toContain('MIN_VALID_NODES_TO_OPEN');
    }
    const risks = await readFile(resolve(contentRoot, 'en', '08-risks.md'), 'utf8');
    expect(risks).toContain('Early on there may be only one to three nodes, so the two-thirds rule (3.5) rests on one '
      + 'or two of them.');
    expect(await readFile(resolve(contentRoot, 'zh-CN', '08-risks.md'), 'utf8')).not.toContain('参照节点');
  });
});
