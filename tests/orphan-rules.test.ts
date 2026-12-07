import { describe, expect, it } from 'vitest';
import { checkOrphanLine, groupRectsIntoLines } from '../scripts/orphan-rules.mjs';

describe('checkOrphanLine', () => {
  it('accepts three CJK characters and rejects two or one after punctuation is removed', () => {
    expect(checkOrphanLine({ lastLineText: '新方式。', lastLineWidth: 30, contentWidth: 100 }))
      .toEqual({ failed: false, reason: null });
    expect(checkOrphanLine({ lastLineText: '方式。', lastLineWidth: 30, contentWidth: 100 }))
      .toEqual({ failed: true, reason: 'orphan-cjk' });
    expect(checkOrphanLine({ lastLineText: '式。', lastLineWidth: 30, contentWidth: 100 }))
      .toEqual({ failed: true, reason: 'orphan-cjk' });
  });

  it('accepts a final Latin line with two words and rejects one word', () => {
    expect(checkOrphanLine({ lastLineText: 'hold value', lastLineWidth: 50, contentWidth: 100 }))
      .toEqual({ failed: false, reason: null });
    expect(checkOrphanLine({ lastLineText: 'value', lastLineWidth: 50, contentWidth: 100 }))
      .toEqual({ failed: true, reason: 'orphan-word' });
  });

  it('counts mixed CJK and Latin or numeric tokens as weighted units', () => {
    expect(checkOrphanLine({ lastLineText: '块', lastLineWidth: 5, contentWidth: 100 }))
      .toEqual({ failed: true, reason: 'orphan-cjk' });
    expect(checkOrphanLine({ lastLineText: '方', lastLineWidth: 5, contentWidth: 100 }))
      .toEqual({ failed: true, reason: 'orphan-cjk' });
    expect(checkOrphanLine({ lastLineText: '7,272 份', lastLineWidth: 5, contentWidth: 100 }))
      .toEqual({ failed: false, reason: null });
    expect(checkOrphanLine({ lastLineText: '高 50%。', lastLineWidth: 5, contentWidth: 100 }))
      .toEqual({ failed: false, reason: null });
    expect(checkOrphanLine({
      lastLineText: 'ZSAT 的归属和金额只有持有人自己知道。',
      lastLineWidth: 5,
      contentWidth: 100,
    }))
      .toEqual({ failed: false, reason: null });
  });

  it('applies orphan-word and short-line only when no CJK character is present', () => {
    expect(checkOrphanLine({ lastLineText: '7,272', lastLineWidth: 50, contentWidth: 100 }))
      .toEqual({ failed: true, reason: 'orphan-word' });
    expect(checkOrphanLine({ lastLineText: '7,272 份', lastLineWidth: 5, contentWidth: 100 }))
      .toEqual({ failed: false, reason: null });
    expect(checkOrphanLine({ lastLineText: 'words here', lastLineWidth: 19, contentWidth: 100 }))
      .toEqual({ failed: true, reason: 'short-line' });
    expect(checkOrphanLine({ lastLineText: '方', lastLineWidth: 5, contentWidth: 100 }))
      .toEqual({ failed: true, reason: 'orphan-cjk' });
  });

  it('rejects a line below 20 percent and accepts exactly 20 percent', () => {
    expect(checkOrphanLine({ lastLineText: 'short line', lastLineWidth: 19, contentWidth: 100 }))
      .toEqual({ failed: true, reason: 'short-line' });
    expect(checkOrphanLine({ lastLineText: 'short line', lastLineWidth: 20, contentWidth: 100 }))
      .toEqual({ failed: false, reason: null });
  });

  it('does not count punctuation as CJK characters', () => {
    expect(checkOrphanLine({ lastLineText: '……', lastLineWidth: 30, contentWidth: 100 }))
      .toEqual({ failed: false, reason: null });
  });

  it('reports empty final line text as a measurement error', () => {
    expect(checkOrphanLine({ lastLineText: '', lastLineWidth: 10, contentWidth: 100 }))
      .toEqual({ failed: true, reason: 'measure-error' });
  });
});

describe('groupRectsIntoLines', () => {
  it('groups rectangles with a 6px baseline difference when they overlap vertically', () => {
    const lines = groupRectsIntoLines([
      { character: '引', rect: makeRect(0, 12, 0, 10) },
      { character: '↗', rect: makeRect(6, 18, 12, 20) },
    ]);

    expect(lines).toHaveLength(1);
    expect(lines[0].characters.join('')).toBe('引↗');
  });

  it('keeps vertically adjacent rectangles on separate lines', () => {
    const lines = groupRectsIntoLines([
      { character: '上', rect: makeRect(0, 12, 0, 10) },
      { character: '下', rect: makeRect(12, 24, 0, 10) },
    ]);

    expect(lines).toHaveLength(2);
    expect(lines.map((line) => line.characters.join(''))).toEqual(['上', '下']);
  });

  it('preserves spaces between text nodes without using whitespace rectangles', () => {
    const characters = [...'Shielded transfer'].map((character, index) => ({
      character,
      rect: character.trim() ? makeRect(0, 12, index * 10, index * 10 + 8) : null,
    }));
    const lines = groupRectsIntoLines(characters);

    expect(lines).toHaveLength(1);
    expect(lines[0].characters.join('')).toBe('Shielded transfer');
  });
});

function makeRect(top: number, bottom: number, left: number, right: number) {
  return { top, bottom, left, right, width: right - left, height: bottom - top };
}
