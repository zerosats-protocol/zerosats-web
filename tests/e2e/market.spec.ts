import { expect, test } from '@playwright/test';
import {
  ATOMIC_PER_ZSAT,
  NETWORK_MARKET_PARAMETERS,
  addListing,
  beginClickCount,
  exactPrice,
  expectAvailableZsat,
  getAvailableZsat,
  getClickCount,
  openMarket,
  setupMarketPage,
} from './helpers/market-spec-helpers';

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async ({ page }) => setupMarketPage(page));

test('mock market listing and buy reach signature in at most three clicks each', async ({ page }) => {
  const currentPrice = await openMarket(page);
  await beginClickCount(page);
  const amountZsat = await addListing(page, currentPrice);
  expect(await getClickCount(page)).toBeLessThanOrEqual(3);

  const currentPriceRow = page.locator('.market-ladder tbody tr').filter({
    has: page.locator('.market-ladder-price', { hasText: exactPrice(currentPrice) }),
  }).first();
  await expect(currentPriceRow.locator('.market-ladder-amount'))
    .toHaveText(`${amountZsat.toLocaleString('en-US')} ZSAT`);
  await beginClickCount(page);
  await currentPriceRow.locator('.market-ladder-actions button').nth(1).click();
  await expect(page.getByRole('checkbox').first()).toBeChecked();
  await page.getByRole('button', { name: 'Buy selected lots' }).click();
  const summary = page.getByRole('dialog');
  await expect(summary).toContainText('With no referrer, paid to the no-referrer address');
  await expect(summary.locator('.identifier-copy-button')).toHaveCount(1);
  await expect(summary.getByText('Node · Node', { exact: true })).toHaveCount(0);
  const noReferrerPayoutAddress = NETWORK_MARKET_PARAMETERS.regtest.noReferrerPayoutAddress;
  await expect(summary.locator('code').filter({ hasText: '…' })).toHaveAttribute(
    'aria-label',
    noReferrerPayoutAddress,
  );
  await expect(summary.locator('code').filter({ hasText: '…' }))
    .toHaveText(`${noReferrerPayoutAddress.slice(0, 8)}…${noReferrerPayoutAddress.slice(-8)}`);
  await expect(summary).toContainText('Irreversible');
  const availableBeforeBuy = await getAvailableZsat(page);
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.getByText('Purchase confirmed in the example market.'))
    .toBeVisible({ timeout: 15_000 });
  await expectAvailableZsat(page, BigInt(availableBeforeBuy) + BigInt(amountZsat));
  expect(await getClickCount(page)).toBeLessThanOrEqual(3);

  await page.getByRole('button', { name: /Network status/ }).click();
  const statusTrades = page.locator('.status-trades');
  await expect(statusTrades).toContainText(`${currentPrice.toLocaleString('en-US')} sats/ZSAT`);
  await expect(statusTrades).toContainText('1 package');
});

test('390px ladder actions scroll to and focus their selected market panel in zh-CN', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const currentPrice = await openMarket(page);
  await addListing(page, currentPrice);
  await page.locator('.locale-switch select').selectOption('zh-CN');

  const currentPriceRow = page.locator('.market-ladder tbody tr').filter({
    has: page.locator('.market-ladder-price', { hasText: exactPrice(currentPrice) }),
  }).first();
  await currentPriceRow.locator('.market-ladder-actions button').first().click();
  const listingHeading = page.locator('.market-action-panel-list h2');
  await expect(listingHeading).toBeFocused();
  await expect.poll(async () => {
    const bounds = await listingHeading.boundingBox();
    return Boolean(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 844);
  }).toBe(true);

  await currentPriceRow.locator('.market-ladder-actions button').nth(1).click();
  const buyingHeading = page.locator('.market-action-panel-buy h2');
  await expect(buyingHeading).toBeFocused();
  await expect.poll(async () => {
    const bounds = await buyingHeading.boundingBox();
    return Boolean(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 844);
  }).toBe(true);
});

test('demo example listing can be bought and credits its exact amount', async ({ page }) => {
  const currentPrice = await openMarket(page, true);
  const exampleLots = await page.evaluate(() => (window as unknown as {
    __zsatMockControls: {
      getExampleLots: () => Array<{ id: string; priceSatsPerZsat: number; amountAtomic: string }>;
    };
  }).__zsatMockControls.getExampleLots());
  const exampleLot = exampleLots.find((lot) => lot.priceSatsPerZsat >= currentPrice);
  expect(exampleLot).toBeDefined();
  if (!exampleLot) throw new Error('No visible example lot is at or above the current price.');
  const exampleLotCountBeforeBuy = exampleLots.length;
  const balanceBeforeBuy = BigInt(await getAvailableZsat(page));
  const priceRow = page.locator('.market-ladder tbody tr').filter({
    has: page.locator('.market-ladder-price', { hasText: exactPrice(exampleLot.priceSatsPerZsat) }),
  }).first();

  await priceRow.locator('.market-ladder-actions button').nth(1).click();
  await expect(page.getByRole('checkbox').first()).toBeChecked();
  const selectedLotCount = await page.locator('.market-lot-list input[type="checkbox"]:checked').count();
  expect(selectedLotCount).toBeGreaterThan(0);
  const expectedCreditZsat = BigInt(exampleLot.amountAtomic)
    * BigInt(selectedLotCount) / ATOMIC_PER_ZSAT;
  await page.getByRole('button', { name: 'Buy selected lots' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.getByText('Purchase confirmed in the example market.'))
    .toBeVisible({ timeout: 15_000 });
  await expectAvailableZsat(page, balanceBeforeBuy + expectedCreditZsat);
  const remainingExampleLots = await page.evaluate(() => (window as unknown as {
    __zsatMockControls: { getExampleLots: () => Array<{ id: string }> };
  }).__zsatMockControls.getExampleLots());
  expect(remainingExampleLots).toHaveLength(exampleLotCountBeforeBuy - selectedLotCount);
  expect(remainingExampleLots.some((lot) => lot.id === exampleLot.id)).toBe(false);
});
