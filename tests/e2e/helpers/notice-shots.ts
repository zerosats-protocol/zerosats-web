import { expect, type Page } from '@playwright/test';

// With NOTICE_SHOTS_DIR set, keeps the shown transaction notice in Chinese and English at a desktop and a phone width,
// as <name>-<locale>-<width>.png.
export async function shootNotice(page: Page, name: string) {
  const dir = process.env.NOTICE_SHOTS_DIR;
  if (!dir) return;
  const size = page.viewportSize()!;
  for (const locale of ['zh-CN', 'en']) {
    await page.locator('.locale-switch select').selectOption(locale, { force: true });
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.locator('.transaction-status').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${dir}/${name}-${locale}-${width}.png` });
    }
  }
  await page.setViewportSize(size);
}
