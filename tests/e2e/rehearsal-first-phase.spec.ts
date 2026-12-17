import { expect, test } from '@playwright/test';

// Before the second phase of the launch the rehearsal site opens minting and referral registration only (node/
// launch-phase.ts): the entries of other pages are left out, and the status page does not announce a market.
const closedLinks = /Transfer|Claim|View all/;

test('after minting and before phase two, nothing leads to a page that is not open', async ({ page }) => {
  await page.goto('/en');
  await page.locator('[data-demo-stage-switch] select').selectOption('premarket');
  await expect(page.locator('.hero-phase')).toContainText('minting and referral registration only');
  // Connecting opens the wallet panel.
  await page.getByRole('button', { name: 'Connect wallet' }).first().click();
  const footer = page.locator('.wallet-account-footer');
  await expect(footer.locator('.wallet-account-phase')).toBeVisible();
  await expect(footer.getByRole('button', { name: closedLinks })).toHaveCount(0);
  await expect(footer.getByRole('button', { name: /Referral/ })).toBeVisible();

  await page.goto('/en/status');
  await page.locator('[data-demo-stage-switch] select').selectOption('premarket');
  await expect(page.locator('.status-overview')).toContainText('Minting has ended; the second phase is not open yet');
  await expect(page.locator('main')).not.toContainText('Preparing the market');
});
