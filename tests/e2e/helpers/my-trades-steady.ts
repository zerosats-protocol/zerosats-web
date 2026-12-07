import { expect, type Page } from '@playwright/test';
import { goTo } from './regtest-upgrade-flow';

const LOADING = 'Loading your listings…';
// Two snapshot refreshes (every 15 s) and a little more.
const WATCH_MS = 35_000;

// My trades went back to "Loading your listings…" on every refresh, and Retry showed on lots every node
// had. Opens My trades once the listings are delivered and counts, with a MutationObserver (a flash between two
// samples would be missed), how often the loading line comes back while the page refreshes in the background.
export async function expectMyTradesSteady(page: Page, listings: number) {
  await goTo(page, 'Trade');
  await page.getByRole('tab', { name: 'My trades', exact: true }).click();
  await expect(page.locator('.presign-delivery', { hasText: /^\s*Listed\s*$/ }))
    .toHaveCount(listings, { timeout: 90_000 });
  await page.evaluate((text) => {
    const counter = window as Window & { loadingShows?: number; loadingObserver?: MutationObserver };
    counter.loadingShows = 0;
    let shown = document.body.innerText.includes(text);
    counter.loadingObserver = new MutationObserver(() => {
      const now = document.body.innerText.includes(text);
      if (now && !shown) counter.loadingShows = (counter.loadingShows ?? 0) + 1;
      shown = now;
    });
    counter.loadingObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
  }, LOADING);
  await page.waitForTimeout(WATCH_MS);
  const shows = await page.evaluate(() => {
    const counter = window as Window & { loadingShows?: number; loadingObserver?: MutationObserver };
    counter.loadingObserver?.disconnect();
    return counter.loadingShows ?? 0;
  });
  expect(shows, 'times "Loading your listings…" came back during background refreshes').toBe(0);
  await expect(page.getByRole('button', { name: 'Retry upload' })).toHaveCount(0);
  await expect(page.locator('.presign-delivery', { hasText: /^\s*Listed\s*$/ })).toHaveCount(listings);
}
