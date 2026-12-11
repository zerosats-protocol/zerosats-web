import { expect, test, type Page } from '@playwright/test';
import { setupAppPage } from './helpers/app-spec-helpers';

test.beforeEach(async ({ page }) => setupAppPage(page));

const hero = (page: Page) => page.locator('.home-hero');

test('the home ring draws on canvas and replaces the static mark', async ({ page }) => {
  await page.goto('/en');
  await expect(hero(page)).toHaveClass(/is-ring-ready/);
  await expect(hero(page)).toHaveAttribute('data-ring-state', 'running');
  await expect(hero(page)).toHaveAttribute('data-ring-dots', /^\d+$/);
  await expect(page.locator('.home-hero-fallback')).toHaveCSS('opacity', '0');
  await expect(page.locator('.home-hero-canvas[aria-hidden="true"]')).toHaveCount(3);
});

test('the home ring draws one still frame with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/en');
  await expect(hero(page)).toHaveAttribute('data-ring-state', 'static');
  // The still frame does not change: no animation runs.
  const picture = () => page.locator('.home-hero-canvas.is-back').evaluate((canvas: HTMLCanvasElement) =>
    canvas.toDataURL());
  const first = await picture();
  const blank = await page.locator('.home-hero-canvas.is-back').evaluate((canvas: HTMLCanvasElement) => {
    const empty = document.createElement('canvas');
    empty.width = canvas.width;
    empty.height = canvas.height;
    return empty.toDataURL();
  });
  expect(first).not.toBe(blank);
  await page.waitForTimeout(500);
  expect(await picture()).toBe(first);
});

test('the static mark stays when canvas is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('/en');
  await expect(page.locator('.home-hero-title')).toBeVisible();
  await page.waitForTimeout(800);
  await expect(hero(page)).not.toHaveClass(/is-ring-ready/);
  await expect(page.locator('.home-hero-fallback')).toHaveCSS('opacity', '0.55');
});

test('clicks on buttons and links send no shock wave; clicks on empty space do', async ({ page }) => {
  await page.goto('/en');
  await expect(hero(page)).toHaveAttribute('data-ring-state', 'running');
  await page.locator('.home-hero-actions a, .home-hero-actions button').first().dispatchEvent('pointerdown');
  await expect(hero(page)).not.toHaveAttribute('data-ring-waves', /.*/);
  const box = await hero(page).boundingBox();
  if (!box) throw new Error('no hero box');
  await page.mouse.click(box.x + box.width * .9, box.y + box.height * .4);
  await expect(hero(page)).toHaveAttribute('data-ring-waves', '1');
});

test('a vertical swipe on the first screen scrolls the page', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await setupAppPage(page);
  await page.goto('/en');
  await expect(hero(page)).toHaveAttribute('data-ring-state', 'running');
  const session = await context.newCDPSession(page);
  await session.send('Input.synthesizeScrollGesture', {
    x: 300, y: 420, yDistance: -360, xDistance: 0, gestureSourceType: 'touch', speed: 800,
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(150);
  await context.close();
});

// Fable review 2026-12-10, L4: what the ring does when it is not seen, when the page leaves it, on a new block, and
// when the system setting for reduced motion changes while it runs.
test('the ring stops drawing off screen and while the page is hidden, and resumes', async ({ page }) => {
  await page.goto('/en');
  await expect(hero(page)).toHaveAttribute('data-ring-state', 'running');
  await expect(page.locator('.home-source')).toBeAttached();
  await page.locator('.home-source').scrollIntoViewIfNeeded();
  await expect(hero(page)).toHaveAttribute('data-ring-state', 'paused');
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(hero(page)).toHaveAttribute('data-ring-state', 'running');
  const setHidden = (hidden: boolean) => page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await setHidden(true);
  await expect(hero(page)).toHaveAttribute('data-ring-state', 'paused');
  await setHidden(false);
  await expect(hero(page)).toHaveAttribute('data-ring-state', 'running');
});

test('the ring is destroyed when the page leaves the home page', async ({ page }) => {
  await page.goto('/en');
  await expect(hero(page)).toHaveAttribute('data-ring-state', 'running');
  const host = await hero(page).elementHandle();
  await page.getByRole('link', { name: 'Transfer', exact: true }).first().click();
  await expect(page).toHaveURL(/\/en\/transfer/);
  // The ring's clean-up runs a few milliseconds after the hero leaves the page (second review, finding 1): wait for it.
  await expect.poll(() => host!.evaluate((element: HTMLElement) => [element.isConnected, element.dataset.ringState]))
    .toEqual([false, 'destroyed']);
});

test('a new block sends a shock wave from the ring', async ({ page }) => {
  await page.goto('/en');
  await page.locator('[data-demo-stage-switch] select').selectOption('mint');
  await expect(hero(page)).toHaveAttribute('data-ring-state', 'running');
  await expect(hero(page)).not.toHaveAttribute('data-ring-pulses', /.+/);
  // The market stage of the example data is at a later block than the mint stage.
  await page.locator('[data-demo-stage-switch] select').selectOption('market');
  await expect(hero(page)).toHaveAttribute('data-ring-pulses', '1');
});

test('the ring follows a change of the reduced-motion setting while it runs', async ({ page }) => {
  await page.goto('/en');
  await expect(hero(page)).toHaveAttribute('data-ring-state', 'running');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(hero(page)).toHaveAttribute('data-ring-state', 'static');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(hero(page)).toHaveAttribute('data-ring-state', 'running');
});
