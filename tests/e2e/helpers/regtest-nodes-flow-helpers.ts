import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { REGTEST_WALLET_HELPER_URL } from './regtest-nodes-ports';
import { minimumStandardLotZsat } from '../../../src/market/list-lot-limits';
import { GENESIS_RULE_VERSION, minLotPriceSatsForRuleVersion } from 'zerosats-validator/consensus/params';
import { mintParameters } from '../../../src/node/network-params';

// The ZSAT of one listed lot in the regtest market specs. A share is worth less than the minimum lot price at the
// first stage price (the market opens there once these specs' mints sell), so a lot is the smallest standard lot size
// (1, 2 or 5 x 10^n ZSAT, f3) that reaches the regtest node's (genesis) minimum lot price at that price.
const firstStagePrice = mintParameters('regtest').stageUnitPricesSatsPerZsat[0];
export const TEST_LOT_ZSAT = minimumStandardLotZsat(firstStagePrice, minLotPriceSatsForRuleVersion(GENESIS_RULE_VERSION));

export async function mintShares(page: Page, count: number, units = 20) {
  for (let mintIndex = 0; mintIndex < count; mintIndex += 1) {
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Mint', exact: true })
      .click();
    await page.locator('#mint-units').fill(String(units));
    await page.getByRole('button', { name: 'Review mint' }).click();
    await page.getByRole('button', { name: 'Sign and send the mint transaction' }).click();
    await page.getByRole('button', { name: 'Confirm signature' }).click();
    await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 60_000 });
    await requestMine(page);
    await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' })).toHaveCount(1, { timeout: 60_000 });
    await expect(page.locator('.transaction-status')).toContainText('Confirmed');
    await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
  }
}

export async function claimAll(page: Page) {
  await page.locator('.site-header .brand').click();
  await page.locator('.home-ended-mint a[href="/en/claim"]').click({ timeout: 60_000 });
  await expect(page).toHaveURL('/en/claim');
  await expect(page.locator('.claim-record-list li').first()).toBeVisible({ timeout: 120_000 });
  await page.getByRole('button', { name: /Sign and send the claim transaction/i }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 60_000 });
  await requestMine(page);
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' })).toHaveCount(1, { timeout: 60_000 });
  await expect(page.locator('.transaction-status')).toContainText('Confirmed');
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
}

export async function mineToHeight(request: APIRequestContext, targetHeight: number) {
  const currentHeight = (await (await request.get(`${REGTEST_WALLET_HELPER_URL}/height`)).json()).height as number;
  const blocks = Math.max(0, targetHeight - currentHeight);
  if (blocks === 0) return;
  const mined = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine-and-wait`,
    { data: { blocks }, timeout: 31 * 60_000 });
  expect(mined.ok()).toBe(true);
  expect((await mined.json()).tipHeight).toBe(targetHeight);
}

// STAKE, LIST, BUY and CANCEL open the dialog; its confirmation signs and sends the transaction.
export async function confirmAndMine(page: Page, request: APIRequestContext) {
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  const operationLine = page.locator('.transaction-status p.term-help[aria-live]');
  for (;;) {
    await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 2 * 60_000 });
    // Single-step operations (LIST, BUY, CANCEL) show no step line.
    const operationText = await operationLine.count() > 0 ? await operationLine.textContent() : null;
    const operationStep = operationText?.match(/Step (\d+) of (\d+)/);
    const currentStep = operationStep ? Number(operationStep[1]) : 1;
    const totalSteps = operationStep ? Number(operationStep[2]) : 1;
    const mined = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
    expect(mined.ok()).toBe(true);
    if (currentStep >= totalSteps) break;
    await expect(operationLine).toContainText(`Step ${currentStep + 1} of ${totalSteps}`, { timeout: 2 * 60_000 });
  }
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' })).toHaveCount(1, { timeout: 2 * 60_000 });
  await expect(page.locator('.transaction-status')).toContainText('Confirmed');
}

async function requestMine(page: Page) {
  const response = await page.request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
  expect(response.ok()).toBe(true);
}
