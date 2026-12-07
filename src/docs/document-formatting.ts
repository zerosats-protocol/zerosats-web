export const DOCUMENT_LOCALES = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'] as const;
export type DocumentLocale = (typeof DOCUMENT_LOCALES)[number];

const localeOptions: Readonly<Record<DocumentLocale, string>> = Object.freeze({
  en: 'en-US',
  'zh-CN': 'zh-CN',
  'zh-TW': 'zh-TW',
  ja: 'ja-JP',
  ko: 'ko-KR',
  vi: 'vi-VN',
});

export function isDocumentLocale(value: string | undefined): value is DocumentLocale {
  return DOCUMENT_LOCALES.includes(value as DocumentLocale);
}

export function formatDocumentValue(value: bigint | number | string, locale: DocumentLocale): string {
  if (typeof value === 'string') {
    const [wholePart, fractionalPart] = value.split('.');
    const formattedWhole = new Intl.NumberFormat(localeOptions[locale]).format(BigInt(wholePart));
    if (fractionalPart === undefined) return formattedWhole;
    const decimalSeparator = new Intl.NumberFormat(localeOptions[locale])
      .formatToParts(1.1)
      .find((part) => part.type === 'decimal')?.value ?? '.';
    return `${formattedWhole}${decimalSeparator}${fractionalPart}`;
  }
  return new Intl.NumberFormat(localeOptions[locale]).format(value);
}

export function formatPercent(percent: number, locale: DocumentLocale): string {
  return new Intl.NumberFormat(localeOptions[locale], {
    style: 'percent',
    maximumFractionDigits: 4,
  }).format(percent / 10_000);
}

export function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function escapeAttribute(value: string): string {
  return escapeHtml(value).replaceAll('"', '&quot;');
}
