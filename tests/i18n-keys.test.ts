import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Dictionary {
  [key: string]: string | Dictionary;
}

type Glossary = Record<string, Record<string, string> | string[]>;

const terminologyExceptions = [
  { term: 'unit', key: 'docs.bitcoinBody' },
] as const;

const locales = ['en', 'zh-CN', 'zh-TW', 'ko', 'ja', 'vi'] as const;
const privacyVoucherPromotionTerms = {
  en: [/\bfree\b/i, /\bgift\b/i, /\bbonus\b/i],
  'zh-CN': [/附送/, /赠送/, /赠/, /送/],
  'zh-TW': [/附送/, /贈送/, /贈/, /送/],
  ko: [/무료/, /선물/, /보너스/, /공짜/],
  ja: [/無料/, /贈り物/, /プレゼント/, /ボーナス/],
  vi: [/miễn phí/i, /tặng/i, /quà/i, /thưởng/i],
} as const;

function readLocale(locale: string): Dictionary {
  return JSON.parse(
    readFileSync(new URL(`../src/i18n/${locale}.json`, import.meta.url), 'utf8'),
  ) as Dictionary;
}

function readGlossary(): Glossary {
  return JSON.parse(
    readFileSync(new URL('../src/i18n/glossary.json', import.meta.url), 'utf8'),
  ) as Glossary;
}

function flattenStrings(dictionary: Dictionary, prefix = ''): Map<string, string> {
  const entries = new Map<string, string>();

  for (const [key, value] of Object.entries(dictionary)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      entries.set(fullKey, value);
      continue;
    }
    for (const [nestedKey, nestedValue] of flattenStrings(value, fullKey)) {
      entries.set(nestedKey, nestedValue);
    }
  }

  return entries;
}

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{[^{}]+\}/g)].map(([placeholder]) => placeholder).sort();
}

function sourceContainsTerm(value: string, term: string): boolean {
  const inflection = term === 'lot' || term === 'unit' ? 's?' : '';
  const matches = value.matchAll(new RegExp(`\\b${term}${inflection}\\b`, 'gi'));

  for (const [match] of matches) {
    if (term === 'claim' && match === 'CLAIM') {
      continue;
    }
    return true;
  }

  return false;
}

describe('locale translations', () => {
  const english = flattenStrings(readLocale('en'));

  it('includes every network status key in all six locales', () => {
    const statusKeys = [...english.keys()].filter((key) => key.startsWith('statusPage.'));

    for (const locale of locales) {
      const translations = flattenStrings(readLocale(locale));
      for (const key of statusKeys) {
        expect(translations.has(key), `${locale}.${key}`).toBe(true);
      }
    }
  });

  it('keeps English and Simplified Chinese keys aligned and reports other locale gaps', () => {
    const englishKeys = [...english.keys()].filter((key) => !key.endsWith('_one')).sort();
    const simplifiedChineseKeys = [...flattenStrings(readLocale('zh-CN')).keys()].sort();
    expect(simplifiedChineseKeys, 'zh-CN').toEqual(englishKeys);

    for (const locale of locales.slice(2)) {
      const translations = flattenStrings(readLocale(locale));
      const missingKeys = englishKeys.filter((key) => !translations.has(key));
      process.stdout.write(`${locale}: ${missingKeys.length} missing translation keys\n`);
    }
  });

  it('defines every literal t() key used by pages and components in English and Simplified Chinese', () => {
    const translationKeys = [...english.keys()];
    const simplifiedChinese = flattenStrings(readLocale('zh-CN'));
    const sourceFiles = collectSourceFiles(new URL('../src/', import.meta.url));

    for (const sourceFile of sourceFiles) {
      const source = readFileSync(sourceFile, 'utf8');
      const keys = [...source.matchAll(/\bt\('([^']+\.[^']+)'/g)].map((match) => match[1]);
      for (const key of keys) {
        expect(translationKeys, `${sourceFile.pathname}: en.${key}`).toContain(key);
        expect(simplifiedChinese.has(key), `${sourceFile.pathname}: zh-CN.${key}`).toBe(true);
      }
    }
  });

  it('keeps transaction type codes out of user-facing translations', () => {
    const transactionTypes = /\b(?:BUY|LIST|CLAIM|MINT|CANCEL|TRANSFER)\b/;

    for (const locale of locales) {
      for (const [key, value] of flattenStrings(readLocale(locale))) {
        expect(value, `${locale}.${key}`).not.toMatch(transactionTypes);
      }
    }
  });

  it('keeps each translation placeholder set identical to English', () => {
    for (const locale of locales.slice(1)) {
      const translations = flattenStrings(readLocale(locale));
      for (const [key, englishValue] of english) {
        if (!translations.has(key)) continue;
        const actualPlaceholders = placeholders(translations.get(key) ?? '');
        const expectedPlaceholders = placeholders(englishValue);

        expect(actualPlaceholders, `${locale}.${key}`).toEqual(expectedPlaceholders);
      }
    }
  });

  it('uses the referral terminology in every locale', () => {
    const glossary = readGlossary();
    const term = glossary['referral · referrer · referral code · referral link'];
    expect(term).toEqual({
      'zh-CN': '引荐 · 引荐人 · 引荐码 · 引荐链接',
      'zh-TW': '引薦 · 引薦人 · 引薦碼 · 引薦連結',
      ko: '소개 · 소개자 · 소개 코드 · 소개 링크',
      ja: '紹介 · 紹介者 · 紹介コード · 紹介リンク',
      vi: 'giới thiệu · người giới thiệu · mã giới thiệu · liên kết giới thiệu',
      en: 'Referral · referrer · referral code · referral link',
    });

    const expectedLabels = {
      'zh-CN': ['引荐', '引荐人', '引荐码', '引荐链接'],
      'zh-TW': ['引薦', '引薦人', '引薦碼', '引薦連結'],
      ko: ['소개', '소개자', '소개 코드', '소개 링크'],
      ja: ['紹介', '紹介者', '紹介コード', '紹介リンク'],
      vi: ['Giới thiệu', 'người giới thiệu', 'mã giới thiệu', 'liên kết giới thiệu'],
      en: ['Referral', 'referrer', 'referral code', 'referral link'],
    } as const;

    for (const locale of locales) {
      const dictionary = readLocale(locale);
      const referral = dictionary.referral as Dictionary;
      expect(referral.title, `${locale}.referral.title`).toBe(expectedLabels[locale][0]);
      expect(
        (referral.codeLabel as string).toLocaleLowerCase(locale),
        `${locale}.referral.codeLabel`,
      ).toContain(expectedLabels[locale][2].toLocaleLowerCase(locale));
      expect(
        (referral.copyLink as string).toLocaleLowerCase(locale),
        `${locale}.referral.copyLink`,
      ).toContain(expectedLabels[locale][3].toLocaleLowerCase(locale));
    }
  });

  it('uses the privacy voucher glossary term in all six locale files', () => {
    const glossary = readGlossary();
    const term = glossary['privacy voucher'] as Record<string, string>;
    expect(term).toEqual({
      'zh-CN': '隐私券',
      'zh-TW': '隱私券',
      ko: '프라이버시 바우처',
      ja: 'プライバシー券',
      vi: 'phiếu riêng tư',
      en: 'Privacy voucher',
    });

    for (const locale of locales) {
      const dictionary = flattenStrings(readLocale(locale));
      const canonicalTerm = term[locale].toLocaleLowerCase(locale);
      for (const key of [
        'mint.voucherPurchase',
        'mint.voucherDestination',
        'transaction.vouchersDeducted',
      ]) {
        expect(dictionary.get(key)?.toLocaleLowerCase(locale), `${locale}.${key}`)
          .toContain(canonicalTerm);
      }
    }
  });

  it('keeps promotional wording out of privacy voucher copy in all locales', () => {
    const glossary = readGlossary();
    const terms = glossary['privacy voucher'] as Record<string, string>;

    for (const locale of locales) {
      const dictionary = flattenStrings(readLocale(locale));
      const canonicalTerm = terms[locale].toLocaleLowerCase(locale);
      for (const [key, value] of dictionary) {
        const isPrivacyVoucherCopy = /voucher/i.test(key)
          || value.toLocaleLowerCase(locale).includes(canonicalTerm);
        if (!isPrivacyVoucherCopy) continue;
        for (const forbiddenTerm of privacyVoucherPromotionTerms[locale]) {
          expect(value, `${locale}.${key} contains forbidden wording ${forbiddenTerm}`)
            .not.toMatch(forbiddenTerm);
        }
      }
    }
  });

  it('uses glossary terms when the English source contains the term', () => {
    const glossary = readGlossary();
    const checkedLocales = ['zh-CN', 'zh-TW', 'ko', 'ja', 'vi'];
    const glossaryTerms = ['mint', 'lot', 'claim', 'unit'];
    const mismatches: string[] = [];

    for (const locale of checkedLocales) {
      const translations = flattenStrings(readLocale(locale));

      for (const [key, englishValue] of english) {
        if (!translations.has(key)) continue;
        for (const term of glossaryTerms) {
          if (!sourceContainsTerm(englishValue, term)) {
            continue;
          }

          // In these contexts, unit means a measurement unit or unit price, not a mint share.
          const isTerminologyException = terminologyExceptions.some(
            (exception) => exception.term === term && exception.key === key,
          );
          if (isTerminologyException) {
            continue;
          }

          const glossaryEntry = glossary[term];
          if (!glossaryEntry || Array.isArray(glossaryEntry)) {
            throw new Error(`Missing glossary term: ${term}`);
          }

          const translatedTerm = glossaryEntry[locale];
          const translation = translations.get(key) ?? '';
          const localizedText = translation.toLocaleLowerCase(locale);
          const localizedTerm = translatedTerm?.toLocaleLowerCase(locale) ?? '';
          const japaneseVerbStem = locale === 'ja' && term === 'claim'
            ? localizedTerm.slice(0, -1)
            : '';

          if (
            !localizedTerm ||
            (!localizedText.includes(localizedTerm) && !localizedText.includes(japaneseVerbStem))
          ) {
            mismatches.push(`${locale}.${key} must contain ${term} (${translatedTerm ?? 'missing'})`);
          }
        }
      }
    }

    expect(mismatches).toEqual([]);
  });
});

function collectSourceFiles(directory: URL): URL[] {
  const sourceFiles: URL[] = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const entryUrl = new URL(entry.name, directory);
    if (entry.isDirectory()) {
      sourceFiles.push(...collectSourceFiles(new URL(`${entry.name}/`, directory)));
      continue;
    }
    if (entry.isFile() && /\.(?:ts|tsx)$/.test(entry.name)) {
      sourceFiles.push(entryUrl);
    }
  }

  return sourceFiles;
}
