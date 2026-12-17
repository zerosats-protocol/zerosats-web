import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { setupAppPage } from './helpers/app-spec-helpers';

// The first screen of the home page with the most it can hold: the testnet notice and a rules-upgrade line over the
// page, as on signet before an upgrade (second review, finding 4).
const LOCALES = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'] as const;
const SIZES = [{ width: 360, height: 800 }, { width: 375, height: 812 }, { width: 1440, height: 900 }] as const;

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
        // The market's label and lead are in place: the fullest first screen.
        await expect(page.locator('.home-hero-eyebrow')).toBeVisible();
        await expect(page.locator('.home-hero .docs-testnet-notice')).toBeVisible();
        await addUpgradeLine(page);
        await expect(page.locator('.upgrade-notice')).toBeVisible();
        const buy = page.locator('.home-hero-actions .button-primary').first();
        await expect(buy).toBeVisible();
        // Measured at rest: the copy and the buttons rise 18 px into place as the page opens.
        await page.locator('.home-hero-foot').evaluate((foot) =>
          Promise.all(foot.getAnimations().map((animation) => animation.finished)));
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

// The rehearsal's line wraps to two, three or four lines on a phone (its build has no testnet notice). It goes where App
// renders it, above the page header, with the text of its language.
for (const locale of LOCALES) {
  test(`the ${locale} buy button is on the first screen under the rehearsal's line`, async ({ page }) => {
    const dictionary = JSON.parse(await readFile(new URL(`../../src/i18n/${locale}.json`, import.meta.url), 'utf8'));
    const notice: string = dictionary.network.rehearsalNotice;
    expect(notice).toBeTruthy();
    for (const size of [{ width: 360, height: 800 }, { width: 390, height: 844 }, { width: 768, height: 1024 },
      { width: 1440, height: 900 }]) {
      await page.setViewportSize(size);
      await page.goto(`/${locale}`);
      await page.locator('[data-demo-stage-switch] select').selectOption('market');
      await expect(page.locator('.home-hero-eyebrow')).toBeVisible();
      await page.addStyleTag({
        content: '.dev-control, [data-demo-stage-switch], .home-hero .docs-testnet-notice { display: none !important; }',
      });
      await page.evaluate((text) => {
        const line = document.createElement('p');
        line.className = 'rehearsal-notice';
        line.textContent = text;
        document.querySelector('header.site-header')?.before(line);
      }, notice);
      await page.locator('.home-hero-foot').evaluate((foot) =>
        Promise.all(foot.getAnimations().map((animation) => animation.finished)));
      const button = await page.locator('.home-hero-actions .button-primary').first().boundingBox();
      const tabs = await page.locator('.mobile-tabs').boundingBox();
      const limit = tabs && tabs.height > 0 ? tabs.y : size.height;
      expect(button!.y + button!.height, `${locale} at ${size.width}`).toBeLessThanOrEqual(limit);
    }
  });
}

const TEXT = ['.docs-testnet-notice', '.home-hero-eyebrow', '.home-hero-title', '.home-readout', '.home-hero-copy',
  '.home-hero-actions'] as const;

async function openMarketHome(page: Page, locale: string, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.goto(`/${locale}`);
  await page.locator('[data-demo-stage-switch] select').selectOption('market');
  await expect(page.locator('.home-hero-eyebrow')).toBeVisible();
  await addUpgradeLine(page);
  await page.locator('.home-hero-foot').evaluate((foot) =>
    Promise.all(foot.getAnimations().map((animation) => animation.finished)));
}

// On a phone the ring has a band of its own above the text (12-11): before, it lay behind the notice, the title and
// the readout, which hid most of it, and its front dots fell on the letters. The band holds no text, is tall enough
// to show a ring (it gives way first when the text needs room), and the buy button still ends above the tab bar
// (the test above).
for (const locale of LOCALES) {
  test(`on a phone the ${locale} ring has its own band above the text`, async ({ page }) => {
    for (const size of [{ width: 375, height: 812 }, { width: 390, height: 844 }, { width: 430, height: 932 }]) {
      await openMarketHome(page, locale, size);
      const boxes = await page.evaluate((selectors) => {
        // A missing element gives no box (null), which fails below with the boxes in the message.
        const box = (selector: string) => {
          const rect = document.querySelector(selector)?.getBoundingClientRect();
          return rect ? { top: Math.round(rect.top), bottom: Math.round(rect.bottom) } : null;
        };
        return { stage: box('[data-hero-stage]')!, hero: box('.home-hero')!, text: selectors.map(box) };
      }, [...TEXT]);
      const where = `${locale} at ${size.width} × ${size.height}: ${JSON.stringify(boxes)}`;
      expect(boxes.stage.top, where).toBe(boxes.hero.top);
      expect(boxes.stage.bottom - boxes.stage.top, where).toBeGreaterThanOrEqual(96);
      for (const text of boxes.text) expect(text?.top ?? -1, where).toBeGreaterThanOrEqual(boxes.stage.bottom);
    }
  });
}

// Nothing of the ring is drawn over the text on a phone (second review, finding 5; 12-11): neither canvas has a lit
// pixel over the notice, the market label, the title, the readout, the copy or the buttons, read from the canvases
// themselves over a second of frames once the dots have arrived; the band itself is lit.
test('on a phone no dot, glow, orbit or beam lies over the text', async ({ page }) => {
  await openMarketHome(page, 'en', { width: 375, height: 812 });
  await expect(page.locator('.home-hero')).toHaveAttribute('data-ring-state', 'running');
  await page.waitForTimeout(4_000);
  const lit = await page.evaluate(async (selectors) => {
    const counts: Record<string, number> = { band: 0 };
    const litIn = (canvas: HTMLCanvasElement, box: DOMRect) => {
      const canvasBox = canvas.getBoundingClientRect();
      const scale = canvas.width / canvasBox.width;
      const data = canvas.getContext('2d')!.getImageData(Math.round((box.left - canvasBox.left) * scale),
        Math.round((box.top - canvasBox.top) * scale), Math.round(box.width * scale),
        Math.round(box.height * scale)).data;
      let count = 0;
      for (let index = 3; index < data.length; index += 4) if (data[index] > 8) count += 1;
      return count;
    };
    const canvases = [...document.querySelectorAll<HTMLCanvasElement>('.home-hero-canvas.is-back, '
      + '.home-hero-canvas.is-front')];
    for (let frame = 0; frame < 10; frame += 1) {
      await new Promise((done) => setTimeout(done, 100));
      for (const canvas of canvases) {
        counts.band += litIn(canvas, document.querySelector('[data-hero-stage]')!.getBoundingClientRect());
        for (const selector of selectors) {
          counts[selector] = (counts[selector] ?? 0) + litIn(canvas, document.querySelector(selector)!
            .getBoundingClientRect());
        }
      }
    }
    return counts;
  }, [...TEXT]);
  expect(lit.band).toBeGreaterThan(10_000);
  expect({ ...lit, band: 0 }).toEqual({ band: 0, ...Object.fromEntries(TEXT.map((selector) => [selector, 0])) });
});

// The ring moves where it can be seen: two pictures of the band half a second apart differ in many pixels.
test('on a phone the ring visibly moves in its band', async ({ page }) => {
  await openMarketHome(page, 'zh-CN', { width: 390, height: 844 });
  await expect(page.locator('.home-hero')).toHaveAttribute('data-ring-state', 'running');
  await page.waitForTimeout(4_000);
  const changed = await page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>('.home-hero-canvas.is-back')!;
    const stage = document.querySelector('[data-hero-stage]')!.getBoundingClientRect();
    const canvasBox = canvas.getBoundingClientRect();
    const scale = canvas.width / canvasBox.width;
    const read = () => canvas.getContext('2d')!.getImageData(0, Math.round((stage.top - canvasBox.top) * scale),
      canvas.width, Math.round(stage.height * scale)).data;
    const first = read();
    await new Promise((done) => setTimeout(done, 500));
    const second = read();
    let count = 0;
    for (let index = 3; index < first.length; index += 4) if (Math.abs(first[index] - second[index]) > 24) count += 1;
    return count;
  });
  expect(changed).toBeGreaterThan(5_000);
});
