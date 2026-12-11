import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { setupAppPage } from './helpers/app-spec-helpers';

// The redesigned home page in all six languages at a phone, a tablet and a laptop width.
const LOCALES = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'] as const;
const WIDTHS = [375, 768, 1440] as const;
type HomeMessages = { home: Record<string, string> };
const messages = (locale: string) => JSON.parse(
  readFileSync(new URL(`../../src/i18n/${locale}.json`, import.meta.url), 'utf8'),
) as HomeMessages;

test.beforeEach(async ({ page }) => setupAppPage(page));

// Elements whose right edge passes the window, leaving out the sliding band and the canvas art, which are clipped.
async function overflowing(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return [...document.querySelectorAll('.home-page *')]
      .filter((element) => !element.closest('.home-band-track, .home-wordmark, canvas, .home-hero-fallback'))
      .filter((element) => element.getBoundingClientRect().right > width + 1)
      .map((element) => `${element.tagName.toLowerCase()}.${String(element.getAttribute('class'))}`)
      .slice(0, 5);
  });
}

for (const locale of LOCALES) {
  test(`the ${locale} home page fits every width and reads as one sentence`, async ({ page }) => {
    const home = messages(locale).home;
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width < 700 ? 812 : 900 });
      await page.goto(`/${locale}`);
      await page.locator('[data-demo-stage-switch] select').selectOption('market');
      await expect(page.locator('.home-sections .home-source')).toBeVisible();
      const title = page.locator('h1.home-hero-title');
      await expect(title).toHaveAccessibleName(home.mintTitle);
      await expect(title.locator('.home-hero-lines')).toHaveAttribute('aria-hidden', 'true');
      await expect(page.locator('.home-decrypt .home-tag')).toContainText(home.decryptIllustration);
      await expect(page.locator('.home-decrypt-big').first()).toHaveAttribute('aria-hidden', 'true');
      await expect(page.locator('.home-band')).toHaveAccessibleName(new RegExp(home.bandPrivate));
      expect(await overflowing(page), `${locale} at ${width}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${locale} at ${width}`)
        .toBeLessThanOrEqual(width);
    }
  });
}

test('the home page sets no inline style attributes', async ({ page }) => {
  await page.goto('/en');
  await page.locator('[data-demo-stage-switch] select').selectOption('market');
  await expect(page.locator('.home-hero.is-ring-ready')).toBeVisible();
  await expect(page.locator('.home-sections .home-source')).toBeVisible();
  await expect(page.locator('.home-page [style]')).toHaveCount(0);
});

// Before the market opens the title is a sentence of its own (home.premarketTitle), shown whole, not cut into lines:
// laid out as a plain title, it fits every width (Fable review 2026-12-10, L3 and L4).
test('the premarket title is laid out whole and fits every width', async ({ page }) => {
  for (const locale of LOCALES) {
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/${locale}`);
      await page.locator('[data-demo-stage-switch] select').selectOption('premarket');
      const title = page.locator('.home-hero-title');
      await expect(title).toHaveClass(/is-plain/);
      await expect(title).not.toHaveClass(/is-split/);
      expect(await overflowing(page), `${locale} at ${width}`).toEqual([]);
    }
  }
});
