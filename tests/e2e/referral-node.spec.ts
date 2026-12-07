import { expect, test } from '@playwright/test';

test('referral page shows mock eligibility, summary details, and rules', async ({ page }) => {
  await page.goto('/en/referral');
  await expect(page.locator('.page-heading > .eyebrow-muted').first()).toHaveText('Referral');
  await expect(page.locator('.page-example-label')).toHaveText('Example data');
  await expect(page.getByRole('heading', { name: 'Referral' })).toBeVisible();
  await expect(page.locator('.referral-row').first()).toContainText('My referral code');
  await expect(page.locator('.referral-row').nth(1)).toContainText('Bound addresses');
  await expect(page.getByText('An address keeps the first referrer recorded for it permanently.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy referral link' })).toBeEnabled();
});

test('node page shows digest countdown and mock unstaking status', async ({ page }) => {
  await page.goto('/en/node');
  await expect(page.getByText('Next signed checkpoint by this node: in about 120 blocks')).toBeVisible();
  await expect(page.getByText('Node software will be released in a future version.')).toBeVisible();
  await expect(page.getByText(/^Unstaking: unlocks at block \d+$/)).toBeVisible();
});
