import { expect, test } from '@playwright/test';
import {
  ACTIVE_DEMO_ADDRESS,
  ATOMIC_PER_ZSAT,
  MAX_MINT_SHARES_PER_TX,
  MockControls,
  VOUCHERS_PER_MINT,
  ZSAT_PER_SHARE,
  clearExamplesAndDisableRace,
  confirmTransactionSummary,
  expectBalance,
  expectConfirmed,
  getMarketOpeningPrice,
  getMinimumListingAmounts,
  getMintPricing,
  getMockBalance,
  getMyListings,
  getSnapshotHeight,
  getWalletId,
  navigate,
  setStage,
  switchWallet,
  waitForControls,
  setupFullPathPage,
} from './helpers/full-path-spec-helpers';

test.describe.configure({ timeout: 120_000 });

test.beforeEach(async ({ page }) => setupFullPathPage(page));

test('mock wallet completes mint, claim, transfer, partial buy, and cancellation path', async ({ page }) => {
  const totalShares = getMintPricing(0, 0).totalShares;
  const marketPriceSatsPerZsat = getMarketOpeningPrice(totalShares);
  const lotCount = 2;
  const transferAmountZsat = 100n;
  const listingAmounts = getMinimumListingAmounts(marketPriceSatsPerZsat, lotCount);
  const requiredMintZsat = listingAmounts.listingAmountZsat + transferAmountZsat;
  const mintSharesRequired = Number(
    (requiredMintZsat + ZSAT_PER_SHARE - 1n) / ZSAT_PER_SHARE,
  );

  await page.goto('/en/transfer');
  await waitForControls(page);
  await clearExamplesAndDisableRace(page);
  await page.locator('.site-header .wallet-account-trigger').click();
  await expect(page.locator('.site-header .wallet-account-trigger')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#wallet-account-panel')).toBeVisible();
  await expect(page.locator('#wallet-account-panel code').first())
    .toHaveText('No real address in this demo');
  expect(await getWalletId(page)).toBe('wallet-1');

  let sharesLeftToMint = mintSharesRequired;
  let mintedZsat = 0n;
  let mintedVoucherCount = 0n;
  while (sharesLeftToMint > 0) {
    const sharesThisMint = Math.min(sharesLeftToMint, MAX_MINT_SHARES_PER_TX);
    await navigate(page, 'Mint');
    if (sharesThisMint > 1) {
      await page.getByLabel('Shares to mint', { exact: true }).fill(String(sharesThisMint));
    }
    await expect(page.getByLabel('Shares to mint', { exact: true }))
      .toHaveValue(String(sharesThisMint));
    await page.getByRole('button', { name: 'Review mint', exact: true }).click();
    await expect(page.locator('.mint-review p').first())
      .toHaveText(`You will mint ${(ZSAT_PER_SHARE * BigInt(sharesThisMint)).toLocaleString('en')} ZSAT `
        + `(${sharesThisMint} share${sharesThisMint === 1 ? '' : 's'}). Claim it on the claim page after minting ends.`);
    const heightBeforeMint = await getSnapshotHeight(page);
    await page.getByRole('button', { name: 'Record demo mint', exact: true }).click();
    await confirmTransactionSummary(page, 'Mint');
    await expectConfirmed(page, heightBeforeMint, 'mint');
    mintedZsat += ZSAT_PER_SHARE * BigInt(sharesThisMint);
    mintedVoucherCount += BigInt(VOUCHERS_PER_MINT);
    await expectBalance(page, {
      availableZsat: 0n,
      pendingZsat: mintedZsat,
      voucherCount: mintedVoucherCount,
    });
    sharesLeftToMint -= sharesThisMint;
  }

  await setStage(page, 'premarket');
  await page.locator('.site-header .brand').click();
  await page.locator('.home-ended-mint a[href="/en/claim"]').click();
  await expect(page).toHaveURL('/en/claim');
  await expect(page.locator('.claim-amount'))
    .toHaveText(`${mintedZsat.toLocaleString('en-US')} ZSAT`);
  const heightBeforeClaim = await getSnapshotHeight(page);
  await page.getByRole('button', { name: 'Generate claim (demo)', exact: true }).click();
  await confirmTransactionSummary(page, 'Claim');
  await expectConfirmed(page, heightBeforeClaim, 'claim');
  await expectBalance(page, {
    availableZsat: mintedZsat,
    pendingZsat: 0n,
    voucherCount: mintedVoucherCount,
  });

  await page.getByRole('navigation', { name: 'Claim / Transfer', exact: true })
    .getByRole('button', { name: 'After claiming, go to Transfer →' })
    .click();
  await page.getByLabel('Recipient address', { exact: true }).fill(ACTIVE_DEMO_ADDRESS);
  await page.getByLabel('Amount', { exact: true }).fill(transferAmountZsat.toString());
  const heightBeforeTransfer = await getSnapshotHeight(page);
  await page.getByRole('button', { name: 'Review transfer', exact: true }).click();
  await confirmTransactionSummary(page, 'Transfer');
  await expectConfirmed(page, heightBeforeTransfer, 'transfer');
  await expectBalance(page, {
    availableZsat: mintedZsat - transferAmountZsat,
    pendingZsat: 0n,
    voucherCount: mintedVoucherCount - 1n,
  });

  await setStage(page, 'market');
  await navigate(page, 'Trade');
  await page.getByRole('tab', { name: 'List', exact: true }).click();
  const priceText = await page.locator('#market-tick').textContent();
  const priceSatsPerZsat = Number(priceText?.match(/[0-9,]+/)?.[0].replaceAll(',', ''));
  expect(Number.isSafeInteger(priceSatsPerZsat)).toBe(true);
  expect(priceSatsPerZsat).toBe(marketPriceSatsPerZsat);
  const amountPerLotZsat = listingAmounts.amountPerLotZsat;
  const sellerListingZsat = listingAmounts.listingAmountZsat;
  await page.getByLabel('ZSAT to list', { exact: true }).fill(sellerListingZsat.toString());
  const heightBeforeListing = await getSnapshotHeight(page);
  await page.getByRole('button', { name: 'Submit listing', exact: true }).click();
  await confirmTransactionSummary(page, 'List');
  await expectConfirmed(page, heightBeforeListing, 'list');
  // With enough vouchers the default ('auto', docs 7.4) lists with full privacy: one voucher at the demo fee rate,
  // like the transfer above.
  const listingVoucherCount = mintedVoucherCount - 2n;
  await expectBalance(page, {
    availableZsat: mintedZsat - transferAmountZsat - sellerListingZsat,
    pendingZsat: 0n,
    voucherCount: listingVoucherCount,
  });
  const [sellerListingBeforeBuy] = await getMyListings(page);
  expect(sellerListingBeforeBuy).toMatchObject({
    amountAtomic: (sellerListingZsat * ATOMIC_PER_ZSAT).toString(),
    lotCount,
    status: 'open',
  });

  await switchWallet(page, 'wallet-2');
  expect(await getWalletId(page)).toBe('wallet-2');
  await expectBalance(page, { availableZsat: 0n, pendingZsat: 0n, voucherCount: 0n });
  await navigate(page, 'Transfer');
  await navigate(page, 'Trade');
  const currentPriceRow = page.locator('.market-ladder tbody tr').filter({
    has: page.locator('.market-ladder-price', {
      hasText: new RegExp(`^${priceSatsPerZsat.toLocaleString('en-US')}$`),
    }),
  }).first();
  await expect(currentPriceRow.locator('.market-ladder-amount'))
    .toHaveText(`${sellerListingZsat.toLocaleString('en-US')} ZSAT`);
  await currentPriceRow.getByRole('button', { name: 'Buy', exact: true }).click();
  await page.getByRole('button', { name: 'Buy selected lots', exact: true }).click();
  const heightBeforeBuy = await getSnapshotHeight(page);
  await confirmTransactionSummary(page, 'Buy');
  await expectConfirmed(page, heightBeforeBuy, 'buy');
  expect(await getMyListings(page)).toEqual([]);
  const buyerBalance = await getMockBalance(page);
  expect(buyerBalance).toEqual({
    availableZsat: amountPerLotZsat.toString(),
    pendingZsat: '0',
    voucherCount: '0',
  });

  await switchWallet(page, 'wallet-1');
  expect(await getWalletId(page)).toBe('wallet-1');
  await navigate(page, 'Transfer');
  await navigate(page, 'Trade');
  const sellerListingsAfterBuy = await getMyListings(page);
  expect(sellerListingsAfterBuy).toHaveLength(1);
  expect(sellerListingsAfterBuy[0]).toMatchObject({
    amountAtomic: (amountPerLotZsat * ATOMIC_PER_ZSAT).toString(),
    lotCount: 1,
    status: 'open',
  });
  const remainingAmountZsat = BigInt(sellerListingsAfterBuy[0].amountAtomic) / ATOMIC_PER_ZSAT;
  expect(remainingAmountZsat).toBe(sellerListingZsat - amountPerLotZsat);
  const sellerCurrentPriceRow = page.locator('.market-ladder tbody tr').filter({
    has: page.locator('.market-ladder-price', {
      hasText: new RegExp(`^${priceSatsPerZsat.toLocaleString('en-US')}$`),
    }),
  }).first();
  await expect(sellerCurrentPriceRow.locator('.market-ladder-amount'))
    .toHaveText(`${remainingAmountZsat.toLocaleString('en-US')} ZSAT`, { timeout: 15_000 });
  await expectBalance(page, {
    availableZsat: mintedZsat - transferAmountZsat - sellerListingZsat,
    pendingZsat: 0n,
    voucherCount: listingVoucherCount,
  });
  await page.getByRole('tab', { name: 'My trades', exact: true }).click();
  await expect(page.getByRole('checkbox')).toHaveCount(2);
  // Both lots have the same price and age, so the buyer got either one at random: one is sold, the other is open.
  await expect(page.getByRole('checkbox', { disabled: true })).toHaveCount(1);
  await page.getByRole('checkbox', { disabled: false }).check();
  const heightBeforeCancel = await getSnapshotHeight(page);
  await page.getByRole('button', { name: 'Cancel 1 lot', exact: true }).click();
  await confirmTransactionSummary(page, 'Cancel');
  await expectConfirmed(page, heightBeforeCancel, 'cancel');
  await expect.poll(() => page.evaluate(() => (window as unknown as Window & {
    __zsatMockControls: MockControls;
  }).__zsatMockControls.getMyListings()), { timeout: 15_000 }).toEqual([
    expect.objectContaining({ lotCount: 0, status: 'cancelled' }),
  ]);
  await expectBalance(page, {
    availableZsat: mintedZsat - transferAmountZsat - sellerListingZsat + remainingAmountZsat,
    pendingZsat: 0n,
    voucherCount: listingVoucherCount,
  });
  await page.getByRole('tab', { name: 'Buy', exact: true }).click();
  await expect(sellerCurrentPriceRow.locator('.market-ladder-amount'))
    // The selected price row shows 0 when nothing is listed there (an unselected empty row shows a dash).
    .toHaveText('0 ZSAT', { timeout: 15_000 });
  await expect(sellerCurrentPriceRow.getByRole('button', { name: 'Buy', exact: true }))
    .toBeDisabled();
});
