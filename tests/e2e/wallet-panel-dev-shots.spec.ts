import { expect, test } from '@playwright/test';
import { setupAppPage } from './helpers/app-spec-helpers';

// Screenshots of the wallet panel in the mock app at desktop and phone width, with the balances shown, and a check
// that the whole panel fits: its footer (Transfer, Referral, Disconnect) must be reachable without scrolling the panel.
// The output directory comes from PANEL_SHOTS_DIR.
const directory = process.env.PANEL_SHOTS_DIR ?? 'reports/wallet-panel';
const SIZES = [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]] as const;

test.beforeEach(async ({ page }) => setupAppPage(page));

for (const [name, size] of SIZES) {
  test(`the wallet panel fits at ${name} width`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/en/market');
    await page.locator('.wallet-account-trigger').click();
    const panel = page.locator('#wallet-account-panel');
    await expect(panel).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Show balance' }).click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${directory}/after-dev-panel-${name}.png` });
    const metrics = await panel.evaluate((element) => ({
      scrollHeight: element.scrollHeight, clientHeight: element.clientHeight,
    }));
    expect(metrics.scrollHeight, `the panel scrolls at ${name} width`).toBeLessThanOrEqual(metrics.clientHeight + 1);
    await expect(panel.getByRole('button', { name: 'Disconnect' })).toBeInViewport();
    if (name === 'mobile') {
      // The open panel must leave the bottom tab bar reachable.
      const panelBottom = (await panel.boundingBox())!.y + (await panel.boundingBox())!.height;
      const tabsTop = (await page.getByRole('navigation', { name: 'Mobile navigation' }).boundingBox())!.y;
      expect(panelBottom, 'the panel covers the tab bar').toBeLessThanOrEqual(tabsTop);
    }
  });
}
