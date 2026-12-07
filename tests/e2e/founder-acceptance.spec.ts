import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { locales, type Locale } from '../../src/i18n';
import type english from '../../src/i18n/en.json';
import { referralRewardText, setupAppPage, ZSAT_PER_SHARE } from './helpers/app-spec-helpers';

// The founder's own product feedback (10-31 to 11-11), checked on the mock development build in all six languages and
// at desktop and phone widths. Items that need a node build or a real wallet are covered by unit tests or the
// regtest-nodes specs; the acceptance report (follow-up 4) lists which test covers which item.
// Playwright loads specs in Node, which imports JSON only with an import attribute; read the dictionaries instead.
const messages = Object.fromEntries(locales.map((locale) => [locale, JSON.parse(
  readFileSync(new URL(`../../src/i18n/${locale}.json`, import.meta.url), 'utf8'),
) as typeof english])) as Record<Locale, typeof english>;
const en = messages.en;
const WIDTHS = [{ name: 'desktop', width: 1440, height: 900 }, { name: 'phone', width: 390, height: 844 }] as const;
// Screenshots for the items only a person can judge; unset in normal runs.
const SHOT_DIR = process.env.FOUNDER_ACCEPTANCE_SHOTS;

test.beforeEach(async ({ page }) => setupAppPage(page));

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOT_DIR) return;
  mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage: true });
}

async function openHome(page: Page, locale: Locale, stage: 'mint' | 'market', settle = false): Promise<void> {
  await page.goto(`/${locale}`);
  await page.locator('.dev-control select').selectOption(stage);
  await expect(page.locator('.hero-actions button')).toHaveCount(stage === 'mint' ? 3 : 2);
  if (!settle) return;
  // The orbit arrives with a short scale animation; measure once no finite animation is still running.
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((animation) => (
    animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity
  )).length)).toBe(0);
}

type Box = { left: number; right: number; top: number; bottom: number; center: number };

async function boxOf(page: Page, selector: string): Promise<Box> {
  return page.locator(selector).first().evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
      center: (rect.left + rect.right) / 2 };
  });
}

test.describe('founder feedback acceptance', () => {
  // Several tests walk six languages or five widths.
  test.describe.configure({ timeout: 90_000 });
  for (const viewport of WIDTHS) {
    test(`10-31 the header shows one logo, the ZER◎SATS wordmark, in six languages (${viewport.name})`,
      async ({ page }) => {
        await page.setViewportSize(viewport);
        for (const locale of locales) {
          await page.goto(`/${locale}`);
          const header = page.locator('.site-header');
          await expect(header.locator('.logo-mark')).toHaveCount(1);
          await expect(header.locator('.brand .brand-word .brand-o .logo-mark')).toHaveCount(1);
          await expect(header.locator('img')).toHaveCount(0);
          await expect(header.locator('.brand')).toHaveText('ZERSATS');
          await expect(header.locator('.brand')).toHaveAccessibleName(messages[locale].brand.name);
        }
        await shot(page, `01-header-${viewport.name}`);
      });

    test(`11-04 home offers mint, trade and transfer, then trade and transfer, with the wallet top right (${
      viewport.name})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      for (const locale of locales) {
        const home = messages[locale].home;
        await openHome(page, locale, 'mint');
        await expect(page.locator('.hero-actions button')).toHaveText([
          new RegExp(`^${home.ctaMint}`), home.ctaTrade, home.ctaTransfer,
        ]);
        const wallet = await boxOf(page, '.site-header .wallet-account-trigger');
        expect(wallet.left).toBeGreaterThan(viewport.width / 4);
        expect(wallet.bottom).toBeLessThan(100);
        if (locale === 'en' || locale === 'zh-CN') await shot(page, `03-home-mint-${locale}-${viewport.name}`);
        await openHome(page, locale, 'market');
        // Minting has ended: buying is the trade entry, and mint leaves the navigation.
        await expect(page.locator('.hero-actions button')).toHaveText([new RegExp(`^${home.ctaBuy}`), home.ctaTransfer]);
        if (locale === 'en' || locale === 'zh-CN') await shot(page, `03-home-market-${locale}-${viewport.name}`);
      }
    });
  }

  test('10-31 home cards line up with the node orbit at every width', async ({ page }) => {
    for (const width of [390, 768, 1024, 1440, 2000]) {
      await page.setViewportSize({ width, height: 900 });
      await openHome(page, 'en', 'market', true);
      const orbit = await boxOf(page, '.home-hero-stage .node-orbit');
      const hero = await boxOf(page, '.home-hero-stage .hero');
      for (const cards of ['.home-figures', '.home-steps']) {
        const box = await boxOf(page, cards);
        if (width <= 768) {
          // One column: the orbit is centred over the cards.
          expect(Math.abs(orbit.center - box.center), `${cards} at ${width}`).toBeLessThanOrEqual(1);
        } else {
          // Two columns: the text starts at the cards' left edge and the orbit ends at their right edge.
          expect(Math.abs(hero.left - box.left), `${cards} left at ${width}`).toBeLessThanOrEqual(1);
          expect(Math.abs(orbit.right - box.right), `${cards} right at ${width}`).toBeLessThanOrEqual(1);
        }
      }
      // On a phone the three entries come before the orbit.
      if (width === 390) {
        expect((await boxOf(page, '.hero-actions')).bottom).toBeLessThanOrEqual(orbit.top);
      }
    }
  });

  test('11-09 a seller can page past the first nine prices and list far above the current price', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/en/market');
    await page.waitForFunction(() => Boolean((window as unknown as { __zsatMockControls?: unknown }).__zsatMockControls));
    await page.evaluate((amount) => (window as unknown as {
      __zsatMockControls: { setAvailableZsat: (value: string) => void };
    }).__zsatMockControls.setAvailableZsat(amount), (ZSAT_PER_SHARE * 3n).toString());
    // Enough vouchers for full privacy, so the fee choice does not stop the listing.
    await page.evaluate(() => (window as unknown as {
      __zsatMockControls: { setVoucherCount: (count: string) => void };
    }).__zsatMockControls.setVoucherCount('100'));
    await page.locator('.dev-control select').selectOption('market');
    const prices = page.locator('.market-ladder tbody .market-ladder-price');
    // The first page: lower prices that have lots, then the current price 40 and the eight ticks above it.
    await expect(prices.last()).toHaveText('65');
    await expect(prices.filter({ hasText: /^40$/ })).toHaveCount(1);
    const higher = page.getByRole('button', { name: 'Show higher prices' });
    await higher.click();
    await expect(prices).toHaveText(['70', '75', '80', '85', '90', '95', '100', '110', '120']);
    await higher.click();
    await expect(prices).toHaveText(['130', '140', '150', '160', '170', '180', '190', '200', '225']);
    const row = page.locator('.market-ladder tbody tr').filter({
      has: page.locator('.market-ladder-price', { hasText: /^225$/ }),
    });
    await row.locator('.market-ladder-actions button').first().click();
    const listPanel = page.locator('.market-trade-panel');
    await expect(listPanel).toContainText('225 sats/ZSAT');
    await page.getByLabel('ZSAT to list').fill(ZSAT_PER_SHARE.toString());
    await shot(page, '09-list-high-price-desktop');
    await page.getByRole('button', { name: 'Submit listing' }).click();
    await page.getByRole('button', { name: 'Confirm signature' }).click();
    await expect(page.getByText('Listing confirmed in the example market.')).toBeVisible({ timeout: 15_000 });
    // The chosen price stays after the listing confirms; it is not pulled back to the current price.
    await expect(listPanel).toContainText('225 sats/ZSAT');
    await expect(row.locator('.market-ladder-amount')).toContainText(ZSAT_PER_SHARE.toLocaleString('en'));
    // "Lower" walks back one page at a time, then turns the ladder below the current price.
    const lower = page.getByRole('button', { name: 'Show lower prices' });
    await lower.click();
    await expect(prices.first()).toHaveText('70');
    await lower.click();
    await expect(prices.last()).toHaveText('65');
    await lower.click();
    await expect(prices).toHaveText(['40', '38', '36', '34', '32', '30', '28', '26', '24']);
  });

  test('11-09 the listing form asks for the ZSAT amount first and shows the lot count after it', async ({ page }) => {
    // Since 3adc6ef the seller types only the amount; it is split into standard lots, and the count is shown below.
    await page.goto('/en/market');
    await page.locator('.dev-control select').selectOption('market');
    await page.getByRole('tab', { name: en.market.tab.list }).click();
    const panel = page.locator('.market-trade-panel [role="tabpanel"]');
    await expect(panel.locator('input[type="number"]')).toHaveCount(1);
    await expect(panel.locator('input[type="number"]')).toHaveId('market-amount');
    await panel.locator('#market-amount').fill(ZSAT_PER_SHARE.toString());
    const amountTop = (await boxOf(page, '#market-amount')).top;
    const lotCount = panel.locator('.market-breakdown > div').filter({ hasText: en.market.lotCount });
    await expect(lotCount).toBeVisible();
    expect((await lotCount.boundingBox())!.y).toBeGreaterThan(amountTop);
  });

  test('11-11 the referral reward reads 1,000 ZSAT per share in six languages', async ({ page }) => {
    expect(referralRewardText).toBe('1,000');
    for (const locale of locales) {
      await page.goto(`/${locale}/mint`);
      await expect(page.locator('main')).toContainText(`${referralRewardText} ZSAT`);
    }
  });
});
