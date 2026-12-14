import { expect, test } from '@playwright/test';
import {
  ZSAT_PER_SHARE,
  activateByKeyboard,
  addListing,
  exactPrice,
  expectAvailableZsat,
  expectConfirmedTransaction,
  getAvailableZsat,
  getConfirmedTransactionCount,
  loadedExampleLots,
  mintParameters,
  nextTick,
  openMarket,
  readExampleLots,
  seedMockAvailableZsat,
  seedMockVoucherCount,
  setDemoRaceMode,
  simulateSelectedLotRace,
  setupMarketPage,
  smallestListingZsat,
} from './helpers/market-spec-helpers';

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async ({ page }) => setupMarketPage(page));

test('mock market reports a pre-confirmation race without payment', async ({ page }) => {
  const currentPrice = await openMarket(page, true);
  const exampleLots = await loadedExampleLots(page);
  const exampleLot = exampleLots.find((lot) => lot.priceSatsPerZsat >= currentPrice);
  expect(exampleLot).toBeDefined();
  if (!exampleLot) throw new Error('No visible example lot is at or above the current price.');
  const availableBeforeBuy = await getAvailableZsat(page);
  const confirmedCountBeforeBuy = await getConfirmedTransactionCount(page);
  const examplePrice = exampleLot.priceSatsPerZsat;
  const examplePriceRow = page.locator('.market-ladder tbody tr').filter({
    has: page.locator('.market-ladder-price', { hasText: exactPrice(examplePrice) }),
  }).first();
  await examplePriceRow.locator('.market-ladder-actions button').nth(1).click();
  await expect(page.locator('.market-lot-list input[type="checkbox"]:checked')).toHaveCount(1);
  await page.getByRole('button', { name: 'Buy selected lots' }).click();
  // The selected lot is one at random of those at this price, so every one of them is taken.
  const lotsAtPrice = exampleLots.filter((lot) => lot.priceSatsPerZsat === examplePrice).length;
  for (let taken = 0; taken < lotsAtPrice; taken += 1) await simulateSelectedLotRace(page, examplePrice);
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  const failedTransaction = page.locator('.transaction-status.failed');
  await expect(failedTransaction.locator('code'))
    .toHaveText('MOCK_LOT_TAKEN', { timeout: 15_000 });
  await expect(failedTransaction).toContainText(
    'At least one selected lot is no longer available. No payment was taken. Select the lots again.',
    { timeout: 15_000 },
  );
  await expectAvailableZsat(page, BigInt(availableBeforeBuy));
  expect(await readExampleLots(page)).toHaveLength(exampleLots.length - lotsAtPrice);
  const confirmedCountAfterBuy = await getConfirmedTransactionCount(page);
  expect(confirmedCountAfterBuy).toBe(confirmedCountBeforeBuy);
});

test('mock market supports selecting and cancelling multiple listings', async ({ page }) => {
  const currentPrice = await openMarket(page);
  const firstAmount = await addListing(page, currentPrice);
  const secondAmount = await addListing(page, nextTick(currentPrice));
  const availableBeforeCancel = await getAvailableZsat(page);
  await page.getByRole('tab', { name: 'My trades' }).click();
  await expect(page.getByRole('checkbox')).toHaveCount(2);
  await page.getByRole('checkbox').nth(0).check();
  await page.getByRole('checkbox').nth(1).check();
  await page.getByRole('button', { name: 'Cancel 2 lots' }).click();
  await expect(page.getByRole('dialog')).toContainText('Refundable anchor');
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.getByText('Selected listings canceled in the example market.'))
    .toBeVisible({ timeout: 15_000 });
  await expectAvailableZsat(
    page,
    BigInt(availableBeforeCancel) + BigInt(firstAmount) + BigInt(secondAmount),
  );
  await expect(page.getByText('No listings found for this wallet')).toBeVisible();
});

test('keyboard can complete listing, buying, and cancellation', async ({ page }) => {
  const currentPrice = await openMarket(page);
  const amountZsat = smallestListingZsat(currentPrice);
  const currentPriceRow = page.locator('.market-ladder tbody tr').filter({
    has: page.locator('.market-ladder-price', { hasText: exactPrice(currentPrice) }),
  }).first();

  const availableBeforeFirstListing = BigInt(await getAvailableZsat(page));
  await activateByKeyboard(currentPriceRow.locator('.market-ladder-actions button').first());
  await page.getByLabel('ZSAT to list').fill(String(amountZsat));
  await activateByKeyboard(page.getByRole('button', { name: 'Submit listing' }));
  await expect(page.getByRole('dialog')).toBeVisible();
  await activateByKeyboard(page.getByRole('button', { name: 'Confirm signature' }));
  await expectConfirmedTransaction(page);
  await expectAvailableZsat(page, availableBeforeFirstListing - BigInt(amountZsat));
  await expect(currentPriceRow.locator('.market-ladder-amount'))
    .toHaveText(`${amountZsat.toLocaleString('en-US')} ZSAT`);

  const nextPrice = nextTick(currentPrice);
  const nextPriceRow = page.locator('.market-ladder tbody tr').filter({
    has: page.locator('.market-ladder-price', { hasText: exactPrice(nextPrice) }),
  }).first();
  const nextAmountZsat = smallestListingZsat(nextPrice);
  const availableBeforeSecondListing = await getAvailableZsat(page);
  await activateByKeyboard(nextPriceRow.locator('.market-ladder-actions button').first());
  await page.getByLabel('ZSAT to list').fill(String(nextAmountZsat));
  await activateByKeyboard(page.getByRole('button', { name: 'Submit listing' }));
  await activateByKeyboard(page.getByRole('button', { name: 'Confirm signature' }));
  await expectConfirmedTransaction(page);
  await expectAvailableZsat(
    page,
    BigInt(availableBeforeSecondListing) - BigInt(nextAmountZsat),
  );
  await expect(nextPriceRow.locator('.market-ladder-amount'))
    .toHaveText(`${nextAmountZsat.toLocaleString('en-US')} ZSAT`);

  await activateByKeyboard(currentPriceRow.locator('.market-ladder-actions button').nth(1));
  await activateByKeyboard(page.getByRole('button', { name: 'Buy selected lots' }));
  await expect(page.getByRole('dialog')).toBeVisible();
  await activateByKeyboard(page.getByRole('button', { name: 'Confirm signature' }));
  await expectConfirmedTransaction(page);
  await expect(page.getByText('Purchase confirmed in the example market.'))
    .toBeVisible({ timeout: 15_000 });

  await activateByKeyboard(page.getByRole('tab', { name: 'My trades' }));
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  const listingCheckbox = page.getByRole('checkbox').first();
  await listingCheckbox.focus();
  await listingCheckbox.press('Space');
  const cancelButton = page.getByRole('button', { name: 'Cancel 1 lot' });
  await expect(cancelButton).toBeEnabled();
  await activateByKeyboard(cancelButton);
  await expect(page.getByRole('dialog')).toBeVisible();
  await activateByKeyboard(page.getByRole('button', { name: 'Confirm signature' }));
  await expectConfirmedTransaction(page);
  await expect(page.getByText('Selected listings canceled in the example market.'))
    .toBeVisible({ timeout: 15_000 });
});

test('LIST with too few vouchers stops and offers both payment choices with nothing selected', async ({ page }) => {
  await page.goto('/en/market');
  await setDemoRaceMode(page, 'disabled');
  const availableZsat = ZSAT_PER_SHARE * BigInt(mintParameters('regtest').totalShares);
  await seedMockAvailableZsat(page, availableZsat.toString());
  await seedMockVoucherCount(page, '0');
  await page.getByLabel('Mock network stage').selectOption('market');
  await expect(page.getByRole('heading', { name: 'Price ladder' })).toBeVisible();
  await page.getByRole('tab', { name: 'List', exact: true }).click();
  await page.getByLabel('ZSAT to list').fill(ZSAT_PER_SHARE.toString());
  // Docs 7.4, as for TRANSFER: the wallet never falls back to semi-private by itself.
  await expect(page.getByText(/Full privacy needs about [\d,]+ available privacy vouchers?\. Choose how to continue:/))
    .toBeVisible();
  await expect(page.locator('input[name="privacy-payment-mode"]:checked')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Submit listing' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Buy vouchers' })).toBeVisible();
  await page.getByRole('button', { name: 'Pay the fee with my own BTC (this reveals your BTC address)' }).click();
  await expect(page.locator('input[name="privacy-payment-mode"][value="semi"]')).toBeChecked();
  await expect(page.getByRole('button', { name: 'Submit listing' })).toBeEnabled();
});
