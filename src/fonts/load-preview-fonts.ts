import type { Locale } from '../i18n';

export function loadLocaleFonts(locale: Locale): void {
  if (locale === 'zh-CN') void import('./zh-CN.css');
}
