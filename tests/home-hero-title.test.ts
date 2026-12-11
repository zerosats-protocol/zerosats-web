import { describe, expect, it } from 'vitest';
import { getMessage, loadLocale, type Locale } from '../src/i18n';
import { splitHeroTitle } from '../src/pages/home/hero-title';
import {
  scrambleFrameCount, scrambleNoisePool, scrambleProgress, scrambledText,
} from '../src/pages/home/hero-scramble';

const LOCALES: Locale[] = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'];

const expectedLines: Record<Locale, string[][]> = {
  'zh-CN': [['比特币上的'], ['隐私', '货币。']],
  'zh-TW': [['比特幣上的'], ['隱私', '貨幣。']],
  ja: [['ビットコイン上の'], ['プライベート', 'マネー。']],
  // The dictionaries hold a no-break space before the last word (line-tail rule); the cut keeps it.
  ko: [['비트코인 위의'], ['프라이빗\u00a0', '머니.']],
  en: [['Private'], ['money on'], ['Bitcoin.']],
  vi: [['Tiền riêng tư'], ['trên\u00a0', 'Bitcoin.']],
};

describe('the home title split into lines', () => {
  it.each(LOCALES)('cuts the dictionary title of %s without changing a word', async (locale) => {
    await loadLocale(locale);
    const title = getMessage(locale, 'home.mintTitle');
    const lines = splitHeroTitle(title, locale);
    expect(lines.map((line) => line.map((part) => part.text))).toEqual(expectedLines[locale]);
    const joined = lines.map((line) => line.map((part) => part.text).join('')).join(' ');
    expect(joined.replace(/\s+/gu, '')).toBe(title.replace(/\s+/gu, ''));
    expect(lines.flat().map((part) => part.tone).at(-1)).toBe('accent');
  });

  it('falls back to the whole title when the dictionary no longer fits the cut', () => {
    expect(splitHeroTitle('比特币上的隐私货币', 'zh-CN')).toEqual([[{ text: '比特币上的隐私货币', tone: 'solid' }]]);
    expect(splitHeroTitle('比特币上的隐私货币。！', 'zh-CN')).toEqual(
      [[{ text: '比特币上的隐私货币。！', tone: 'solid' }]]);
    expect(splitHeroTitle('Private money on Bitcoin!!', 'en')).toEqual(
      [[{ text: 'Private money on Bitcoin!!', tone: 'solid' }]]);
    expect(splitHeroTitle('Private money of Bitcoin', 'en')).toEqual(
      [[{ text: 'Private money of Bitcoin', tone: 'solid' }]]);
  });
});

describe('the title reveal', () => {
  it('draws noise from the locale script, and A to Z for Latin text', () => {
    expect(scrambleNoisePool('ZSAT 是隐私资产，ZSAT 隐私')).toBe('是隐私资产');
    expect(scrambleNoisePool('Tiền riêng tư')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  });

  it('reveals a part one character every three frames after its delay, keeping spaces', () => {
    const noise = () => 0;
    // Part 1 starts at frame 6 + 9 = 15: the first character shows from frame 16, the second from frame 19.
    expect(scrambledText('ab c', 1, 15, 'X', noise)).toBe('XX X');
    expect(scrambledText('ab c', 1, 16, 'X', noise)).toBe('aX X');
    expect(scrambledText('ab c', 1, 19, 'X', noise)).toBe('ab X');
    expect(scrambledText('ab c', 1, 25, 'X', noise)).toBe('ab c');
  });

  it('ends after the last part has settled', () => {
    // Last part index 1 with 3 characters: 6 + 9 + 3 * 3 + 2.
    expect(scrambleFrameCount(['隐私', '货币。'])).toBe(26);
  });

  it('follows the clock, so a slow device ends the reveal no later than designed', () => {
    const parts = ['Private', 'money on', 'Bitcoin.'];
    const designedMs = (scrambleFrameCount(parts) + 1) * 38;
    expect(scrambleProgress(parts, 0)).toEqual({ frame: 0, done: false });
    expect(scrambleProgress(parts, 380).frame).toBe(10);
    expect(scrambleProgress(parts, designedMs - 1).done).toBe(false);
    // A tick that comes late (a slow device) jumps to where the clock is, and ends at the designed length.
    expect(scrambleProgress(parts, designedMs).done).toBe(true);
    expect(scrambleProgress(parts, 3 * designedMs).done).toBe(true);
  });
});

