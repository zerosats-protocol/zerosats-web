import { expect, test } from '@playwright/test';
import { GENESIS_RULE_VERSION, minLotPriceSatsForRuleVersion } from 'zerosats-validator/consensus/params';
import { minimumStandardLotZsat } from '../../src/market/list-lot-limits';
import {
  ACTIVE_DEMO_ADDRESS,
  ZSAT_PER_SHARE,
  connectMockWalletFromMint,
  exactPrice,
  expectConfirmedMarketTransaction,
  expectConfirmedMockTransaction,
  expectMockAvailableZsat,
  getMockAvailableZsat,
  shareAmountText,
  setupAppPage,
} from './helpers/app-spec-helpers';

test.beforeEach(async ({ page }) => setupAppPage(page));

test('demo node divergence warns while market buy and listing remain available', async ({ page }) => {
  await page.goto('/en/market');
  await page.waitForFunction(() => Boolean((window as unknown as {
    __zsatMockControls?: { setAvailableZsat: (amount: string) => void };
  }).__zsatMockControls));
  await page.evaluate((amountZsat) => (window as unknown as {
    __zsatMockControls: { setAvailableZsat: (amount: string) => void };
  }).__zsatMockControls.setAvailableZsat(amountZsat), (ZSAT_PER_SHARE * 100n).toString());
  // About divergence, not the payment choice: enough vouchers for full privacy.
  await page.evaluate(() => (window as unknown as {
    __zsatMockControls: { setVoucherCount: (count: string) => void };
  }).__zsatMockControls.setVoucherCount('100'));
  await page.getByLabel('Mock network stage').selectOption('market');
  await expect(page.getByRole('heading', { name: 'Price ladder' })).toBeVisible();
  const currentPrice = Number(await page.locator('.market-ladder tbody tr').first()
    .locator('.market-ladder-price').textContent());
  const row = page.locator('.market-ladder tbody tr').filter({
    has: page.locator('.market-ladder-price', { hasText: exactPrice(currentPrice) }),
  }).first();
  await row.locator('.market-ladder-actions button').first().click();
  // One share (9,000 ZSAT) is not a standard lot: part of it would stay in the wallet. List one standard lot instead.
  const listedZsat = minimumStandardLotZsat(currentPrice, minLotPriceSatsForRuleVersion(GENESIS_RULE_VERSION));
  await page.getByLabel('ZSAT to list').fill(listedZsat.toString());
  const availableBeforeListing = await getMockAvailableZsat(page);
  // The example market already has lots at this price, so the listing adds to the row's amount.
  const ladderZsat = async () => Number(((await row.locator('.market-ladder-amount').textContent()) ?? '')
    .replace(/[^0-9.]/g, ''));
  const ladderBeforeListing = await ladderZsat();
  await page.getByRole('button', { name: 'Submit listing' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.getByText('Listing confirmed in the example market.'))
    .toBeVisible({ timeout: 15_000 });
  await expectConfirmedMarketTransaction(page);
  await expectMockAvailableZsat(page, availableBeforeListing - listedZsat);
  await expect.poll(ladderZsat, { timeout: 15_000 }).toBeCloseTo(ladderBeforeListing + Number(listedZsat), 2);
  await page.getByRole('banner').getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Simulate node divergence').check();
  await page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Trade' }).click();

  const warning = page.getByRole('alert');
  await expect(warning).toHaveCount(1);
  await expect(warning).toHaveText(
    'Nodes disagree about the current chain state. Check the network status and wait for nodes to converge before relying on the displayed market data. (LOCAL_STATE_ROOT_MISMATCH)',
  );
  const currentPriceRow = page.locator('.market-ladder tbody tr').filter({
    has: page.locator('.market-ladder-price', { hasText: exactPrice(currentPrice) }),
  }).first();
  await currentPriceRow.locator('.market-ladder-actions button').nth(1).click();
  const buyButton = page.getByRole('button', { name: 'Buy selected lots' });
  await expect(buyButton).toBeEnabled();
  await buyButton.click();
  const buyDialog = page.getByRole('dialog');
  await expect(buyDialog).toBeVisible();
  const availableBeforeBuy = await getMockAvailableZsat(page);
  // The example market's lots at this price are not all one share, so the purchase is what the selected lots hold.
  const selectedLotTexts = await page.locator('.market-lot-list li').filter({
    has: page.locator('input:checked'),
  }).locator('.market-lot-main .mono').allTextContents();
  expect(selectedLotTexts.length).toBeGreaterThan(0);
  const boughtZsat = selectedLotTexts.reduce((sum, text) => sum + BigInt(text.replace(/[^0-9]/g, '')), 0n);
  await buyDialog.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.getByText('Purchase confirmed in the example market.'))
    .toBeVisible({ timeout: 15_000 });
  await expectConfirmedMarketTransaction(page);
  await expectMockAvailableZsat(page, availableBeforeBuy + boughtZsat);

  await page.getByRole('tab', { name: 'List', exact: true }).click();
  await page.getByLabel('ZSAT to list').fill(ZSAT_PER_SHARE.toString());
  const listingButton = page.getByRole('button', { name: 'Submit listing' });
  await expect(listingButton).toBeEnabled();
  await listingButton.click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('wallet starts hidden and asks how to pay when no privacy vouchers are available', async ({ page }) => {
  await page.goto('/en/transfer');
  await page.locator('.wallet-account-trigger').click();
  await expect(page.locator('#wallet-account-panel')).toBeVisible();
  await page.getByRole('button', { name: 'Add demo spendable balance' }).click();
  await page.locator('.wallet-account-trigger').click();
  await page.getByRole('button', { name: 'Show balance' }).click();
  await expect(page.locator('#wallet-account-panel')).toContainText(`${shareAmountText} ZSAT`);
  await expect(page.getByLabel('Recipient address')).toHaveAttribute(
    'placeholder',
    'Enter a ZSAT address.',
  );
  await expect(page.getByLabel('Recipient address')).toHaveAttribute('maxlength', '116');
  await page.getByLabel('Recipient address').fill(ACTIVE_DEMO_ADDRESS);
  await page.getByLabel('Amount').fill('250');
  // Too few vouchers: the wallet stops and offers both choices with nothing selected (docs 7.4).
  await expect(page.getByText('Full privacy needs about 1 available privacy voucher. Choose how to continue:')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review transfer' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Buy vouchers' })).toBeVisible();
  await expect(page.locator('input[name="privacy-payment-mode"]:checked')).toHaveCount(0);
  await page.getByRole('button', { name: 'Pay the fee with my own BTC (this reveals your BTC address)' }).click();
  await expect(page.locator('input[name="privacy-payment-mode"][value="semi"]')).toBeChecked();
  await expect(page.getByRole('button', { name: 'Review transfer' })).toBeEnabled();
});

test('full-privacy mock transfer lists voucher debit before signature in two clicks', async ({ page }) => {
  await page.goto('/en/mint');
  await connectMockWalletFromMint(page);
  await page.getByRole('button', { name: 'Review mint' }).click();
  await page.getByRole('button', { name: 'Record demo mint' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page).toHaveURL('/en', { timeout: 8000 });
  await expect(page.locator('#wallet-account-panel')).toBeVisible();
  await page.getByRole('button', { name: 'Transfer →' }).click();
  await expect(page).toHaveURL('/en/transfer');
  await expect(page.getByText(
    'The node pays the BTC network fee and deducts about 1 privacy voucher for this transaction.',
  )).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Add demo spendable balance' }).click();
  await page.getByLabel('Recipient address').fill(ACTIVE_DEMO_ADDRESS);
  await page.getByLabel('Amount').fill('250');
  await page.evaluate(() => {
    const testWindow = window as Window & { transferClickCount?: number };
    testWindow.transferClickCount = 0;
    document.addEventListener('click', () => {
      testWindow.transferClickCount = (testWindow.transferClickCount ?? 0) + 1;
    }, true);
  });
  await page.getByRole('button', { name: 'Review transfer' }).click();
  const summary = page.getByRole('dialog');
  await expect(summary.locator('.transaction-fee-row').first()).toContainText('1,116 sats');
  await expect(summary).toContainText('The node pays the BTC network fee.');
  await expect(summary).toContainText('Privacy vouchers deducted from your wallet');
  await expect(summary.locator('.transaction-fee-row').filter({
    hasText: 'Privacy vouchers deducted from your wallet',
  })).toContainText('1');
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  const clickCount = await page.evaluate(() => (
    (window as Window & { transferClickCount?: number }).transferClickCount ?? 0
  ));
  expect(clickCount).toBeLessThanOrEqual(3);
  await expectConfirmedMockTransaction(page, 'mock-transfer-');
  await page.locator('.wallet-account-trigger').click();
  await page.getByRole('button', { name: 'Show balance' }).click();
  await expect(page.locator('#wallet-account-panel')).toContainText(`${(ZSAT_PER_SHARE - 250n).toLocaleString('en')} ZSAT`);
  await expect(page.locator('#wallet-account-panel .wallet-account-holdings'))
    .toContainText(/Privacy vouchers\s+4\b/);
  await expect(page.locator('#wallet-account-panel')).toContainText('Transfer');
});

test('wallet transfers privacy vouchers through summary and reduces the confirmed balance', async ({ page }) => {
  await page.goto('/en/mint');
  await connectMockWalletFromMint(page);
  await page.getByRole('button', { name: 'Review mint' }).click();
  await page.getByRole('button', { name: 'Record demo mint' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page).toHaveURL('/en', { timeout: 8000 });
  await expect(page.locator('#wallet-account-panel')).toBeVisible();
  await page.getByRole('button', { name: 'Transfer →' }).click();
  await expect(page).toHaveURL('/en/transfer');
  await page.locator('.wallet-account-trigger').click();
  await page.getByRole('button', { name: 'Show balance' }).click();
  await expect(page.locator('#wallet-account-panel .wallet-account-holdings'))
    .toContainText(/Privacy vouchers\s+5\b/);
  await page.getByRole('tab', { name: 'Privacy vouchers' }).click();
  await page.locator('#voucher-recipient').fill(ACTIVE_DEMO_ADDRESS);
  await page.locator('#voucher-amount').fill('2');
  await expect(page.getByText('4 privacy vouchers available to transfer')).toBeVisible();
  await page.getByRole('button', { name: 'Review voucher transfer' }).click();
  const summary = page.getByRole('dialog');
  await expect(summary).toContainText('Privacy voucher transfer');
  await expect(summary).toContainText('2 privacy vouchers');
  await expect(summary.locator('.transaction-fee-row').first()).toContainText('1,116 sats');
  await expect(summary).toContainText('The node pays the BTC network fee.');
  await expect(summary).toContainText('You cannot reverse this transfer.');
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expectConfirmedMockTransaction(page, 'mock-voucher-transfer-');
  const trigger = page.locator('.wallet-account-trigger');
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  const accountPanel = page.locator('#wallet-account-panel');
  if (await accountPanel.getByRole('button', { name: 'Show balance' }).count() > 0) {
    await accountPanel.getByRole('button', { name: 'Show balance' }).click();
  }
  await expect(accountPanel.locator('.wallet-account-holdings')).toContainText(/Privacy vouchers\s+2\b/);
});

test('iPhone 13 transfer summary fits with the longest receiving address', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  expect(ACTIVE_DEMO_ADDRESS).toHaveLength(116);
  await page.goto('/en/transfer');
  await page.locator('.wallet-account-trigger').click();
  await page.getByRole('button', { name: 'Add demo spendable balance' }).click();
  await page.getByLabel('Recipient address').fill(ACTIVE_DEMO_ADDRESS);
  await page.getByLabel('Amount').fill('250');
  await page.getByRole('button', { name: 'Pay the fee with my own BTC (this reveals your BTC address)' }).click();
  let pageSize = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(pageSize.scrollWidth).toBeLessThanOrEqual(pageSize.innerWidth);
  await page.getByRole('button', { name: 'Review transfer' }).click();

  pageSize = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(pageSize.scrollWidth).toBeLessThanOrEqual(pageSize.innerWidth);
  const summary = page.getByRole('dialog');
  await expect(summary.locator('code.sensitive-identifier'))
    .toHaveAttribute('aria-label', ACTIVE_DEMO_ADDRESS);
  await expect(summary.getByRole('button', { name: 'Copy' })).toBeVisible();
  const confirmButton = page.getByRole('button', { name: 'Confirm signature' });
  await expect(confirmButton).toBeEnabled();
  await confirmButton.click();
});

test('iPhone 13 voucher transfer summary fits with the longest receiving address', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  expect(ACTIVE_DEMO_ADDRESS).toHaveLength(116);
  await page.goto('/en/mint');
  await connectMockWalletFromMint(page);
  await page.getByRole('button', { name: 'Review mint' }).click();
  await page.getByRole('button', { name: 'Record demo mint' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page).toHaveURL('/en', { timeout: 8000 });
  await expect(page.locator('#wallet-account-panel')).toBeVisible();
  await page.getByRole('button', { name: 'Transfer →' }).click();
  await expect(page).toHaveURL('/en/transfer');
  await page.getByRole('tab', { name: 'Privacy vouchers' }).click();
  await page.locator('#voucher-recipient').fill(ACTIVE_DEMO_ADDRESS);
  await page.locator('#voucher-amount').fill('2');
  let pageSize = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(pageSize.scrollWidth).toBeLessThanOrEqual(pageSize.innerWidth);
  await page.getByRole('button', { name: 'Review voucher transfer' }).click();

  pageSize = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(pageSize.scrollWidth).toBeLessThanOrEqual(pageSize.innerWidth);
  const summary = page.getByRole('dialog');
  await expect(summary.locator('code.sensitive-identifier'))
    .toHaveAttribute('aria-label', ACTIVE_DEMO_ADDRESS);
  await expect(summary.getByRole('button', { name: 'Copy' })).toBeVisible();
  const confirmButton = page.getByRole('button', { name: 'Confirm signature' });
  await expect(confirmButton).toBeEnabled();
  await confirmButton.click();
});

test('semi-private mock transfer shows wallet-paid fee before signature in two clicks using keyboard', async ({ page }) => {
  await page.goto('/en/transfer');
  await page.locator('.wallet-account-trigger').click();
  await page.getByRole('button', { name: 'Add demo spendable balance' }).click();
  await page.getByLabel('Recipient address').fill(ACTIVE_DEMO_ADDRESS);
  await page.getByLabel('Amount').fill('250');
  await page.getByRole('button', { name: 'Pay the fee with my own BTC (this reveals your BTC address)' }).click();
  await page.evaluate(() => {
    const testWindow = window as Window & { transferClickCount?: number };
    testWindow.transferClickCount = 0;
    document.addEventListener('click', () => {
      testWindow.transferClickCount = (testWindow.transferClickCount ?? 0) + 1;
    }, true);
  });
  const reviewTransfer = page.getByRole('button', { name: 'Review transfer' });
  for (let tabCount = 0; tabCount < 40; tabCount += 1) {
    if (await reviewTransfer.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(reviewTransfer).toBeFocused();
  await page.keyboard.press('Enter');
  const summary = page.getByRole('dialog');
  await expect(summary.locator('.transaction-output-row strong').first()).toHaveText('250 ZSAT');
  await expect(summary.locator('.transaction-fee-row').first()).toContainText('1,116 sats');
  await expect(summary).toContainText('Your BTC wallet pays the BTC network fee.');
  await expect(summary.locator('.transaction-fee-row').filter({
    hasText: 'Privacy vouchers deducted from your wallet',
  })).toContainText('0');
  const confirmSignature = page.getByRole('button', { name: 'Confirm signature' });
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(confirmSignature).toBeFocused();
  await page.keyboard.press('Enter');
  const clickCount = await page.evaluate(() => (
    (window as Window & { transferClickCount?: number }).transferClickCount ?? 0
  ));
  expect(clickCount).toBeLessThanOrEqual(3);
  await expectConfirmedMockTransaction(page, 'mock-transfer-');
});

test('Escape closes the wallet panel after a transaction is confirmed and its dialog is gone', async ({ page }) => {
  await page.goto('/en/market');
  await page.waitForFunction(() => Boolean((window as unknown as {
    __zsatMockControls?: { setAvailableZsat: (amount: string) => void };
  }).__zsatMockControls));
  await page.evaluate((amountZsat) => (window as unknown as {
    __zsatMockControls: { setAvailableZsat: (amount: string) => void };
  }).__zsatMockControls.setAvailableZsat(amountZsat), (ZSAT_PER_SHARE * 100n).toString());
  await page.evaluate(() => (window as unknown as {
    __zsatMockControls: { setVoucherCount: (count: string) => void };
  }).__zsatMockControls.setVoucherCount('100'));
  await page.getByLabel('Mock network stage').selectOption('market');
  await expect(page.getByRole('heading', { name: 'Price ladder' })).toBeVisible();
  await page.locator('.market-ladder tbody tr').first().locator('.market-ladder-actions button').first().click();
  await page.getByLabel('ZSAT to list').fill(ZSAT_PER_SHARE.toString());
  await page.getByRole('button', { name: 'Submit listing' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.getByText('Listing confirmed in the example market.')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.transaction-dialog')).toHaveCount(0);

  const trigger = page.locator('.wallet-account-trigger');
  await trigger.click();
  await expect(page.locator('#wallet-account-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#wallet-account-panel')).toBeHidden();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});
