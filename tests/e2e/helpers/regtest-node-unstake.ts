import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './regtest-nodes-ports';
import { getRegtestUnstakeDelayBlocks, mineUnstakeDelay } from './regtest-unstake-mining-wait';

export async function unstakeNode(
  page: Page,
  request: APIRequestContext,
  stakeTxid: string,
  expectedAvailableZsat: string,
) {
  await page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  await page.getByRole('button', { name: /Run a node/ }).click();
  const response = await request.post(`${REGTEST_WALLET_HELPER_URL}/unstake-signature`, {
    data: { stakeTxid },
  });
  expect(response.ok()).toBe(true);
  const signature = (await response.json()).signature as string;
  expect(signature).toMatch(/^[0-9a-f]{128}$/);
  await page.locator('.node-action-card details').filter({ hasText: 'Only needed when leaving the node' })
    .locator('summary').click();
  await page.getByLabel('Unstake signature').fill(signature);
  const unstakeButton = page.getByRole('button', { name: 'Request unstake', exact: true });
  await expect(unstakeButton).toBeEnabled();
  await unstakeButton.click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 60_000 });
  const mined = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
  expect(mined.ok()).toBe(true);
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' })).toHaveCount(1, { timeout: 60_000 });
  await expect(page.locator('.transaction-status')).toContainText('Confirmed');
  const delayBlocks = await getRegtestUnstakeDelayBlocks();
  const statusResponse = await request.get(`${REGTEST_NODE_URL}/status-view`);
  expect(statusResponse.ok()).toBe(true);
  const statusView = await statusResponse.json();
  const requestedStake = (statusView.nodes.stakes as Array<{
    stakeTxid: string;
    unstakeRequestedHeight: number;
  }>).find((stake) => stake.stakeTxid === stakeTxid);
  expect(requestedStake).toBeDefined();
  const unlockHeight = requestedStake!.unstakeRequestedHeight + delayBlocks;
  await expect(page.getByText(`Unstaking: unlocks at block ${unlockHeight}`, { exact: true }))
    .toBeVisible({ timeout: 30_000 });
  const targetHeight = await mineUnstakeDelay(request, delayBlocks);
  expect(targetHeight).toBeGreaterThanOrEqual(unlockHeight);
  expect(targetHeight).toBeGreaterThan(0);
  await page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  const trigger = page.locator('.wallet-account-trigger');
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  const show = page.getByRole('button', { name: 'Show balance' });
  if (await show.count()) await show.click();
  const balance = page.locator('#wallet-account-panel .wallet-balance-main');
  await expect(balance).toHaveText(expectedAvailableZsat, { timeout: 2 * 60_000 });
}
