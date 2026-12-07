import type { Locale } from '../i18n';

export function loadLocaleFonts(locale: Locale): void {
  if (locale === 'zh-CN') void import('./zh-CN.css');
  else if (locale === 'zh-TW') void import('./zh-TW.css');
  else if (locale === 'ja') void import('./ja.css');
  else if (locale === 'ko') void import('./ko.css');
}
