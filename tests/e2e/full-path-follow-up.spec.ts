import { expect, test } from '@playwright/test';
import {
  clearExamplesAndDisableRace,
  confirmTransactionSummary,
  getMinimumListingAmounts,
  getMintProgress,
  getMockBalance,
  mockSnapshots,
  navigate,
  setAvailableZsat,
  setStage,
  waitForControls,
  setupFullPathPage,
} from './helpers/full-path-spec-helpers';

test.describe.configure({ timeout: 120_000 });

test.beforeEach(async ({ page }) => setupFullPathPage(page));

test('wallet buys five privacy vouchers after minting and disables purchase during mint', async ({ page }) => {
  await page.goto('/en/transfer');
  await waitForControls(page);
  await page.locator('.site-header .wallet-account-trigger').click();
  await expect(page.getByRole('tab', { name: 'ZSAT' })).toBeVisible();
  await setStage(page, 'market');
  const vouchersBefore = BigInt((await getMockBalance(page)).voucherCount);
  await page.getByRole('tab', { name: 'Privacy vouchers' }).click();
  await page.getByRole('button', { name: 'Buy privacy vouchers', exact: true }).click();
  await expect(page).toHaveURL('/en/vouchers/buy');
  await expect(page.getByLabel('Number of privacy vouchers')).toHaveValue('5');
  await page.getByRole('button', { name: 'Review voucher purchase', exact: true }).click();
  await confirmTransactionSummary(page, 'Privacy voucher purchase');
  await expect(page.locator('.transaction-status ol li').nth(0))
    .toHaveClass(/complete/, { timeout: 15_000 });
  await expect(page.locator('.transaction-status ol li').nth(1))
    .toHaveClass(/complete/, { timeout: 15_000 });
  await expect(page.locator('.transaction-status ol li').nth(2))
    .toHaveClass(/complete/, { timeout: 15_000 });
  await expect(page.locator('.transaction-status ol li').last())
    .toHaveClass(/complete/, { timeout: 15_000 });
  await expect.poll(() => getMockBalance(page).then((balance) => balance.voucherCount))
    .toBe((vouchersBefore + 5n).toString());

  await setStage(page, 'mint');
  await expect(page.getByRole('button', { name: 'Review voucher purchase', exact: true }))
    .toBeDisabled();
  const mintSnapshot = mockSnapshots.mint;
  const blocksRemaining = getMintProgress(mintSnapshot).remainingBlocks;
  expect(blocksRemaining).not.toBeNull();
  if (blocksRemaining === null) throw new Error('mock mint start height must be known');
  expect(blocksRemaining).toBeGreaterThan(0);
  await expect(page.locator('p[role="status"]')).toContainText(
    `Buying opens after minting ends. ${blocksRemaining.toLocaleString('en')} blocks remain.`,
  );
});

test('market listing blocks insufficient ZSAT and shows the exact deficit', async ({ page }) => {
  const availableZsat = 900n;
  const lotCount = 2;
  await page.goto('/en/transfer');
  await waitForControls(page);
  await clearExamplesAndDisableRace(page);
  await setAvailableZsat(page, availableZsat.toString());
  await setStage(page, 'market');
  await expect(page.locator('main')).toHaveAttribute('data-stage', 'market');
  await navigate(page, 'Trade');
  await expect.poll(() => getMockBalance(page), { timeout: 15_000 }).toEqual({
    availableZsat: availableZsat.toString(),
    pendingZsat: '0',
    voucherCount: '0',
  });
  await page.getByRole('tab', { name: 'List', exact: true }).click();

  const priceText = await page.locator('#market-tick').textContent();
  const priceSatsPerZsat = Number(priceText?.match(/[0-9,]+/)?.[0].replaceAll(',', ''));
  expect(Number.isSafeInteger(priceSatsPerZsat)).toBe(true);
  const { listingAmountZsat } = getMinimumListingAmounts(priceSatsPerZsat, lotCount);
  const requestedAmountZsat = listingAmountZsat > availableZsat
    ? listingAmountZsat
    : availableZsat + 1n;
  const expectedShortfallZsat = requestedAmountZsat - availableZsat;

  await page.getByLabel('ZSAT to list', { exact: true }).fill(requestedAmountZsat.toString());
  const listingPanel = page.getByRole('tabpanel');
  await expect(listingPanel.locator('.listing-balance-shortfall'))
    .toHaveText(`You need ${expectedShortfallZsat.toLocaleString('en-US')} more ZSAT to fund this listing.`);
  await expect(listingPanel.getByRole('button', {
    name: 'Submit listing',
    exact: true,
  })).toBeDisabled();
  await expect(page.locator('.transaction-status')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
