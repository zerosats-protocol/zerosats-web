import { expect, test, type Page } from '@playwright/test';
import { setupAppPage } from './helpers/app-spec-helpers';

// The first screen of the home page with the most it can hold: the testnet notice and a rules-upgrade line over the
// page, as on signet before an upgrade (second review, finding 4).
const LOCALES = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'] as const;
const SIZES = [{ width: 375, height: 812 }, { width: 1440, height: 900 }] as const;

test.beforeEach(async ({ page }) => setupAppPage(page));

// The example build has no upgrade to announce: a line of the same kind goes under the page header, where the
// notice stands on a nodes build. Its development controls, which a deployed build does not have, are hidden once
// the stage is chosen.
async function addUpgradeLine(page: Page) {
  await page.evaluate(() => {
    for (const element of document.querySelectorAll<HTMLElement>('.dev-control, [data-demo-stage-switch]')) {
      element.style.setProperty('display', 'none');
    }
    if (document.querySelector('.upgrade-notice')) return;
    const line = document.createElement('div');
    line.className = 'upgrade-notice';
    const text = document.createElement('p');
    text.className = 'inline-result';
    text.textContent = 'Rules v3 take effect at block #334,966.';
    line.append(text);
    document.querySelector('header.site-header')?.after(line);
  });
}

for (const locale of LOCALES) {
  test(`the ${locale} buy button is on the first screen with the testnet notice and an upgrade line`,
    async ({ page }) => {
      for (const size of SIZES) {
        await page.setViewportSize(size);
        await page.goto(`/${locale}`);
        await page.locator('[data-demo-stage-switch] select').selectOption('market');
        await expect(page.locator('.home-hero .docs-testnet-notice')).toBeVisible();
        await addUpgradeLine(page);
        await expect(page.locator('.upgrade-notice')).toBeVisible();
        const buy = page.locator('.home-hero-actions .button-primary').first();
        await expect(buy).toBeVisible();
        const room = await page.evaluate(() => {
          const button = document.querySelector('.home-hero-actions .button-primary')!.getBoundingClientRect();
          const tabs = document.querySelector('.mobile-tabs');
          const tabsTop = tabs && tabs.getBoundingClientRect().height > 0 ? tabs.getBoundingClientRect().top
            : window.innerHeight;
          return { top: Math.round(button.top), bottom: Math.round(button.bottom), limit: Math.round(tabsTop) };
        });
        expect(room.top, `${locale} at ${size.width}`).toBeGreaterThanOrEqual(0);
        expect(room.bottom, `${locale} at ${size.width}: ${JSON.stringify(room)}`).toBeLessThanOrEqual(room.limit);
      }
    });
}

// The phone's front layer leaves the text alone (second review, finding 5): the front canvas has no lit pixel over
// the readout, the copy, the buttons or the notice, read from the canvas itself over a second of frames.
test('on a phone no front dot or glow lies over the text under the title', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/en');
  await page.locator('[data-demo-stage-switch] select').selectOption('market');
  const hero = page.locator('.home-hero');
  await expect(hero).toHaveAttribute('data-ring-state', 'running');
  // The opening flight is over: the dots are in place and the front layer is in use.
  await page.waitForTimeout(4_000);
  const lit = await page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>('.home-hero-canvas.is-front')!;
    const context = canvas.getContext('2d')!;
    const canvasBox = canvas.getBoundingClientRect();
    const scale = canvas.width / canvasBox.width;
    const selectors = ['.docs-testnet-notice', '.home-readout', '.home-hero-copy', '.home-hero-actions'];
    const counts: Record<string, number> = { frontAnywhere: 0 };
    for (let frame = 0; frame < 10; frame += 1) {
      await new Promise((done) => setTimeout(done, 100));
      const all = context.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let index = 3; index < all.length; index += 4) if (all[index] > 8) counts.frontAnywhere += 1;
      for (const selector of selectors) {
        const box = document.querySelector(selector)!.getBoundingClientRect();
        const left = Math.round((box.left - canvasBox.left) * scale);
        const top = Math.round((box.top - canvasBox.top) * scale);
        const width = Math.round(box.width * scale);
        const height = Math.round(box.height * scale);
        const data = context.getImageData(left, top, width, height).data;
        let count = 0;
        for (let index = 3; index < data.length; index += 4) if (data[index] > 8) count += 1;
        counts[selector] = (counts[selector] ?? 0) + count;
      }
    }
    return counts;
  });
  // The front layer is drawn at all (so a blank canvas cannot pass), and not over the text.
  expect(lit.frontAnywhere).toBeGreaterThan(0);
  expect({ ...lit, frontAnywhere: 0 }).toEqual({
    frontAnywhere: 0, '.docs-testnet-notice': 0, '.home-readout': 0, '.home-hero-copy': 0, '.home-hero-actions': 0,
  });
});
