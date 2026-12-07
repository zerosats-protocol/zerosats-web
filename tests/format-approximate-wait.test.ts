import { describe, expect, it } from 'vitest';
import { formatApproximateWait } from '../src/mint/format-approximate-wait';
import { getMessage, loadLocale, locales } from '../src/i18n';

const translate = (key: string, values?: Record<string, string | number>) =>
  Object.entries(values ?? {}).reduce(
    (message, [name, value]) => message.replaceAll(`{${name}}`, String(value)),
    getMessage('en', key),
  );

describe('approximate wait display', () => {
  const expectedByLocale = {
    en: ['{minutes} minutes', '{hours} hours', '{days} days', '30 minutes'],
    'zh-CN': ['{minutes} 分钟', '{hours} 小时', '{days} 天', '30 分钟'],
    'zh-TW': ['{minutes} 分鐘', '{hours} 小時', '{days} 天', '30 分鐘'],
    ko: ['{minutes}분', '{hours}시간', '{days}일', '30분'],
    ja: ['{minutes} 分', '{hours} 時間', '{days} 日', '30 分'],
    vi: ['{minutes} phút', '{hours} giờ', '{days} ngày', '30 phút'],
  } as const;

  it.each(locales)('provides localized wait units for %s', async (locale) => {
    await loadLocale(locale);
    const [minutes, hours, days, expectedTime] = expectedByLocale[locale];
    expect(getMessage(locale, 'mint.approxMinutes')).toBe(minutes);
    expect(getMessage(locale, 'mint.approxHours')).toBe(hours);
    expect(getMessage(locale, 'mint.approxDays')).toBe(days);

    const localTranslate = (key: string, values?: Record<string, string | number>) =>
      Object.entries(values ?? {}).reduce(
        (message, [name, value]) => message.replaceAll(`{${name}}`, String(value)),
        getMessage(locale, key),
      );
    const time = formatApproximateWait(3, localTranslate);
    expect(time).toBe(expectedTime);
    expect(time).toContain('30');
    if (locale !== 'en') expect(time).not.toBe('30 minutes');
  });

  it('shows three blocks as about 30 minutes in every countdown label', () => {
    const time = formatApproximateWait(3, translate);
    expect(time).toBe('30 minutes');
    expect(translate('mint.blocksRemaining', { blocks: 3, time }))
      .toBe('3 blocks remaining · about 30 minutes');
    expect(translate('stage.fallbackPending', { fallbackHeight: 100, blocks: 3, time }))
      .toBe('If staked nodes stay short, a lower opening condition applies from block #100 (in 3 blocks, about 30 minutes).');
    expect(translate('statusPage.aboutDays', { time })).toBe('about 30 minutes');
  });

  it('switches from minutes to hours at the two-hour boundary', () => {
    expect(formatApproximateWait(11, translate)).toBe('110 minutes');
    expect(formatApproximateWait(12, translate)).toBe('2 hours');
  });

  it('switches from hours to days at the two-day boundary', () => {
    expect(formatApproximateWait(287, translate)).toBe('48 hours');
    expect(formatApproximateWait(288, translate)).toBe('2 days');
  });
});
