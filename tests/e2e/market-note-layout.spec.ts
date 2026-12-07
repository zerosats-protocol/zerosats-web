import { expect, test } from '@playwright/test';
import { addListing, exactPrice, openMarket, setupMarketPage } from './helpers/market-spec-helpers';

test.describe.configure({ timeout: 90_000 });

// A full Bitcoin address has no break points. The bound-referrer note must wrap it inside its box, and no note may
// cover the Buy button or widen the page, at a phone width and at a desktop width.
const ADDRESS = 'bcrt1pj83ldxl0j5jtxr3e2ed4kv0ndnmpet2z2cjunull66h8n24pkklqt0abcdef12';

for (const viewport of [{ name: '375', width: 375, height: 812 }, { name: 'desktop', width: 1280, height: 800 }]) {
  test(`a long address in a market note stays inside it and never covers the Buy button at ${viewport.name}`,
    async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await setupMarketPage(page);
      const currentPrice = await openMarket(page);
      await addListing(page, currentPrice);
      const row = page.locator('.market-ladder tbody tr').filter({
        has: page.locator('.market-ladder-price', { hasText: exactPrice(currentPrice) }),
      }).first();
      await row.locator('.market-ladder-actions button').nth(1).click();
      const button = page.getByRole('button', { name: 'Buy selected lots' });
      await expect(button).toBeVisible();
      // The same markup the bound-referrer note renders (MarketBuyPanel BoundReferrerNote).
      await button.evaluate((element, text) => {
        const note = document.createElement('p');
        note.className = 'market-note';
        note.setAttribute('role', 'status');
        note.textContent = text;
        element.parentElement!.insertBefore(note, element);
      }, `Your referrer: ${ADDRESS} (bound)`);
      await button.scrollIntoViewIfNeeded();
      const layout = await button.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        const note = element.parentElement!.querySelector('.market-note')!;
        const noteBox = note.getBoundingClientRect();
        return {
          buttonIsHit: hit === element || element.contains(hit),
          noteBottom: noteBox.bottom, buttonTop: box.top,
          noteTextFits: note.scrollWidth <= note.clientWidth,
          noteWraps: getComputedStyle(note).overflowWrap === 'anywhere',
          pageFits: document.documentElement.scrollWidth <= window.innerWidth,
        };
      });
      expect(layout.buttonIsHit).toBe(true);
      expect(layout.noteBottom).toBeLessThanOrEqual(layout.buttonTop);
      expect(layout.noteWraps).toBe(true);
      expect(layout.noteTextFits).toBe(true);
      expect(layout.pageFits).toBe(true);
      await page.screenshot({ path: `test-results/market-note-${viewport.name}.png` });
    });
}
