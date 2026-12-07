import { expect, test } from '@playwright/test';
import { exactPrice, expectConfirmedTransaction, MIN_LOT_PRICE_SATS, openMarket, setupMarketPage }
  from './helpers/market-spec-helpers';
import { minimumStandardLotZsat } from '../../src/market/list-lot-limits';

test.describe.configure({ timeout: 90_000 });

// In My trades → Selling a lot row is checkbox with lot name, amount, status. A lot expired by a rule upgrade has the
// longest status ("cancel to get it back" is all the seller can do with it), and on a phone it laid the amount over
// the checkbox, so the seller could not tick the lot (found by regtest-nodes-upgrade.spec.ts after v2 took effect).
// The mock market has no rule upgrade, so the row of a lot just listed gets that status text, in the language where
// it is longest (Vietnamese), and the longer English one; the row markup is the one MarketMineListings renders.
// (addListing in market-spec-helpers lists a size that is not a standard lot, so this lists the smallest one itself.)
const EXPIRED_STATUS = [
  'Hết hiệu lực do nâng cấp quy tắc · chỉ có thể hủy để lấy lại',
  'Expired by the rule upgrade · cancel to get it back',
];

for (const viewport of [{ name: '320', width: 320, height: 640 }, { name: '375', width: 375, height: 812 },
  { name: 'desktop', width: 1280, height: 800 }]) {
  for (const status of EXPIRED_STATUS) {
    test(`a lot row with the status "${status.slice(0, 12)}…" keeps its checkbox clear at ${viewport.name}`,
      async ({ page }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await setupMarketPage(page);
        const price = await openMarket(page);
        await page.locator('.market-ladder tbody tr').filter({
          has: page.locator('.market-ladder-price', { hasText: exactPrice(price) }),
        }).first().locator('.market-ladder-actions button').first().click();
        await page.getByLabel('ZSAT to list').fill(minimumStandardLotZsat(price, MIN_LOT_PRICE_SATS).toString());
        await page.getByRole('button', { name: 'Submit listing' }).click();
        await page.getByRole('button', { name: 'Confirm signature' }).click();
        await expectConfirmedTransaction(page);
        await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
        await page.getByRole('tab', { name: 'My trades' }).click();
        const row = page.locator('.market-mine-lot').first();
        await row.locator('.listing-status-tag').evaluate((tag, text) => { tag.textContent = text; }, status);
        const checkbox = row.getByRole('checkbox');
        // Clear of the phone's fixed bottom navigation, at once (the page scrolls smoothly otherwise).
        await checkbox.evaluate((input) => input.scrollIntoView({ block: 'center', behavior: 'instant' }));
        const layout = await row.evaluate((element) => {
          const [label, amount, tag] = [...element.children].slice(0, 3).map((child) => child.getBoundingClientRect());
          const box = element.querySelector('input')!.getBoundingClientRect();
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          return {
            checkboxIsHit: hit === element.querySelector('input') || element.querySelector('label')!.contains(hit),
            inOrder: label.right <= amount.left && amount.right <= tag.left,
            rowFits: element.scrollWidth <= element.clientWidth,
            pageFits: document.documentElement.scrollWidth <= window.innerWidth,
          };
        });
        expect(layout).toEqual({ checkboxIsHit: true, inOrder: true, rowFits: true, pageFits: true });
        await checkbox.check();
        await expect(page.getByRole('button', { name: 'Cancel 1 lot', exact: true })).toBeEnabled();
        await page.screenshot({ path: `test-results/market-lot-row-${viewport.name}-${status.slice(0, 3)}.png` });
      });
  }
}
