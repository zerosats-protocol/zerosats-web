import { expect, test } from '@playwright/test';

// The single-file preview inlines every dynamic import and evaluates it at load, so a browser-only validator entry
// that needs Node globals breaks every page there while dev and production still work.
for (const route of ['#/en', '#/en/transfer', '#/en/mint', '#/en/market', '#/zh-CN/claim']) {
  test(`preview build renders ${route} without page errors`, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(`/${route}`);
    await expect(page.locator('main.main-content')).toBeVisible();
    await expect(page.locator('main.main-content h1').first()).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
}
