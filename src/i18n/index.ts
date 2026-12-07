export const locales = ['en', 'zh-CN', 'zh-TW', 'ko', 'ja', 'vi'] as const;
export type Locale = (typeof locales)[number];
type Dictionary = Record<string, unknown>;
const messages: Partial<Record<Locale, Dictionary>> = {};
const localeLoaders: Partial<Record<Locale, () => Promise<{ default: Dictionary }>>> = {
  en: () => import('./en.json'),
  'zh-CN': () => import('./zh-CN.json'),
  'zh-TW': () => import('./zh-TW.json'),
  ko: () => import('./ko.json'),
  ja: () => import('./ja.json'),
  vi: () => import('./vi.json'),
};

export async function loadLocale(locale: Locale): Promise<void> {
  if (messages[locale]) return;
  const loadDictionary = localeLoaders[locale];
  if (!loadDictionary) return;
  const { default: dictionary } = await loadDictionary();
  messages[locale] = dictionary;
}

export function isLocale(value: string | undefined): value is Locale {
  return locales.includes(value as Locale);
}

export function detectLocale(languages: readonly string[]): Locale {
  for (const language of languages) {
    const exact = language.toLowerCase();
    if (exact === 'zh-tw' || exact === 'zh-hant' || exact.startsWith('zh-hk')) return 'zh-TW';
    if (exact === 'zh' || exact.startsWith('zh-cn') || exact.startsWith('zh-hans')) return 'zh-CN';
    const match = locales.find((locale) => locale.toLowerCase() === exact);
    if (match) return match;
    const base = exact.split('-')[0];
    const baseMatch = locales.find((locale) => locale.toLowerCase() === base);
    if (baseMatch) return baseMatch;
  }
  return 'en';
}

function lookup(dictionary: Dictionary, path: string): string | undefined {
  let value: unknown = dictionary;
  for (const part of path.split('.')) value = (value as Dictionary | undefined)?.[part];
  return typeof value === 'string' ? value : undefined;
}

export function getMessage(locale: string, path: string): string {
  const current = isLocale(locale) ? locale : 'en';
  return lookup(messages[current] ?? messages.en!, path) ?? lookup(messages.en!, path) ?? path;
}

function getPluralMessage(locale: string, path: string, quantity?: string | number): string {
  const current = isLocale(locale) ? locale : 'en';
  if (quantity !== undefined && Number.isFinite(Number(quantity))
    && getPluralCategory(current, Number(quantity)) === 'one') {
    const singularPath = `${path}_one`;
    const singular = lookup(messages[current] ?? messages.en!, singularPath);
    if (singular !== undefined) return singular;
  }
  return getMessage(locale, path);
}

export function translateMessage(
  locale: string,
  path: string,
  values: Record<string, string | number> = {},
): string {
  const quantity = values.count ?? values.blocks ?? values.merges ?? values.vouchers
    ?? values.minutes ?? values.hours ?? values.days ?? values.seconds ?? values.remaining;
  return Object.entries(values).reduce(
    (message, [name, value]) => message.replaceAll(`{${name}}`, String(value)),
    getPluralMessage(locale, path, quantity),
  );
}

export function getPluralCategory(locale: string, count: number): 'one' | 'other' {
  return new Intl.PluralRules(locale).select(count) === 'one' ? 'one' : 'other';
}

export function getLocaleFromPath(pathname: string): Locale | undefined {
  const first = pathname.split('/').filter(Boolean)[0];
  return isLocale(first) ? first : undefined;
}

export function resolveInitialLocale(
  pathname: string,
  savedLocale: string | null,
  browserLanguages: readonly string[],
): Locale {
  const pathLocale = getLocaleFromPath(pathname);
  if (pathLocale) {
    return pathLocale;
  }
  if (isLocale(savedLocale ?? undefined)) {
    return savedLocale as Locale;
  }
  return detectLocale(browserLanguages);
}
