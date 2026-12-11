import type { Locale } from '../../i18n';

// How the home title (home.mintTitle) is drawn: Chinese, Japanese, Korean and Vietnamese in two lines, English in
// three; English and Vietnamese in upper case. The parts are cut from the dictionary text by length, so the page never
// shows words of its own: a dictionary change that no longer fits the cut falls back to the whole title in one plain
// line.
export type HeroTitleTone = 'solid' | 'outline' | 'accent';

export interface HeroTitlePart {
  text: string;
  tone: HeroTitleTone;
}

export type HeroTitleLine = HeroTitlePart[];

// Each line lists its parts as [tone, length in characters]; the white space between lines is dropped.
type LineCut = Array<[HeroTitleTone, number]>;

export const HERO_TITLE_CUTS: Readonly<Record<Locale, readonly LineCut[]>> = {
  'zh-CN': [[['solid', 5]], [['outline', 2], ['accent', 3]]],
  'zh-TW': [[['solid', 5]], [['outline', 2], ['accent', 3]]],
  ja: [[['solid', 8]], [['outline', 6], ['accent', 4]]],
  ko: [[['solid', 7]], [['outline', 5], ['accent', 3]]],
  en: [[['solid', 7]], [['outline', 8]], [['accent', 8]]],
  vi: [[['solid', 13]], [['outline', 5], ['accent', 8]]],
};

// The locales drawn in upper case (v4 layout); the others keep their script as written.
export const HERO_TITLE_UPPER_CASE: readonly Locale[] = ['en', 'vi'];

function plainTitle(title: string): HeroTitleLine[] {
  return [[{ text: title, tone: 'solid' }]];
}

// The title cut into lines and parts. A cut that leaves text over, runs past the end, makes an empty part or puts
// white space at the edge of a line does not fit, and the title is shown whole instead.
export function splitHeroTitle(title: string, locale: Locale): HeroTitleLine[] {
  const characters = Array.from(title);
  const lines: HeroTitleLine[] = [];
  let position = 0;
  for (const cut of HERO_TITLE_CUTS[locale]) {
    while (position < characters.length && /\s/u.test(characters[position])) position += 1;
    const line: HeroTitleLine = [];
    for (const [tone, length] of cut) {
      const text = characters.slice(position, position + length).join('');
      if (Array.from(text).length !== length || text.trim() === '') return plainTitle(title);
      line.push({ text, tone });
      position += length;
    }
    const lineText = line.map((part) => part.text).join('');
    if (lineText !== lineText.trim()) return plainTitle(title);
    lines.push(line);
  }
  return position === characters.length ? lines : plainTitle(title);
}
