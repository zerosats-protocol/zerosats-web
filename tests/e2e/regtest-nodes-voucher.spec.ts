import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { buildDerivationMessage, deriveSpendKeys } from 'zerosats-validator/consensus/browser';
import { deriveSpendKeyIdentity } from 'zerosats-validator/market-settlement-browser';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { claimAll, confirmAndMine, mineToHeight, mintShares } from './helpers/regtest-nodes-flow-helpers';
import { waitForAutomaticDigest } from './helpers/automatic-node-digest';
import { connectAcknowledgingBackup } from './backup-prompt';

async function voucherCount(page: Page): Promise<number> {
  const trigger = page.locator('.wallet-account-trigger');
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  const show = page.getByRole('button', { name: 'Show balance' });
  if (await show.count()) await show.click();
  const text = page.locator('#wallet-account-panel .wallet-account-holdings').getByText(/Privacy vouchers/);
  await expect(text).toHaveText(/Privacy vouchers\s*[\d,]+/, { timeout: 60_000 });
  return Number((await text.textContent())!.replace('Privacy vouchers', '').replaceAll(',', '').trim());
}

async function zsatBalance(page: Page): Promise<string> {
  const trigger = page.locator('.wallet-account-trigger');
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  const show = page.getByRole('button', { name: 'Show balance' });
  if (await show.count()) await show.click();
  return (await page.locator('#wallet-account-panel .wallet-balance-main').textContent())!.trim();
}

async function stakeRelayNode(page: Page, request: APIRequestContext): Promise<void> {
  await page.getByRole('button', { name: /Run a node/ }).click();
  const keys = await (await request.get(`${REGTEST_WALLET_HELPER_URL}/node-public-key`)).json() as {
    publicKey: string; relayPayoutAddress: string;
  };
  await page.getByLabel('Node public key').fill(keys.publicKey);
  await page.locator('.node-payout-preview').getByRole('button', { name: 'Change', exact: true }).click();
  await page.getByLabel('Bitcoin payout address').fill(keys.relayPayoutAddress);
  await page.getByRole('button', { name: 'Stake', exact: true }).click();
  await confirmAndMine(page, request);
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
  const stakes = (await (await request.get(`${REGTEST_NODE_URL}/status-view`)).json()).nodes.stakes as Array<{
    stakeTxid: string;
  }>;
  expect(stakes).toHaveLength(1);
  await waitForAutomaticDigest(request, stakes[0].stakeTxid);
  await expect.poll(async () => {
    const mined = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
    expect(mined.ok()).toBe(true);
    const view = await (await request.get(`${REGTEST_NODE_URL}/status-view`)).json() as {
      nodes: { digests: Array<{ stakeTxid: string }> };
    };
    return view.nodes.digests.some((digest) => digest.stakeTxid === stakes[0].stakeTxid);
  }, { timeout: 2 * 60_000 }).toBe(true);
  await page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
}

test('nodes mode transfers privacy vouchers without moving ZSAT in both payment modes',
  async ({ page, browser, request }) => {
  test.setTimeout(60 * 60_000);
  const sender = await createTaprootTestWallet(new Uint8Array(32).fill(31));
  const receiver = await createTaprootTestWallet(new Uint8Array(32).fill(32));
  const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
    data: { address: sender.address, outputs: [5_000_000, 300_000] },
  });
  expect(funded.ok()).toBe(true);
  await injectTaprootTestWallet(page, sender, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  const receiverContext = await browser.newContext();
  const receiverPage = await receiverContext.newPage();
  await injectTaprootTestWallet(receiverPage, receiver, {
    provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL,
  });
  const signature = await receiver.signMessage(buildDerivationMessage({
    network: 'regtest', purpose: 'spend-key-v1',
  }));
  const keys = await deriveSpendKeys({ signature });
  const receiverIdentity = await deriveSpendKeyIdentity({
    spendSecret: keys.spendSecret, viewPk: keys.viewPk, network: 'regtest',
  });

  await page.goto('/en/transfer');
  await connectAcknowledgingBackup(page);
  await receiverPage.goto('/en/transfer');
  await connectAcknowledgingBackup(receiverPage);
  await mintShares(page, 1, 20);
  const closeHeight = (await (await request.get(`${REGTEST_NODE_URL}/mint/stage`)).json()).mintCloseHeight as number;
  await mineToHeight(request, closeHeight);
  await claimAll(page);
  await page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  await stakeRelayNode(page, request);
  expect(await voucherCount(page)).toBe(5);
  expect(await voucherCount(receiverPage)).toBe(0);
  expect(await zsatBalance(page)).toBe('80,000 ZSAT');
  expect(await zsatBalance(receiverPage)).toBe('0 ZSAT');
  await page.keyboard.press('Escape');
  await receiverPage.keyboard.press('Escape');

  await page.getByRole('tab', { name: 'Privacy vouchers' }).click();
  await page.locator('#voucher-recipient').fill(receiverIdentity.address);
  await page.locator('#voucher-amount').fill('1');
  await expect(page.locator('#voucher-recipient')).toHaveValue(receiverIdentity.address);
  await expect(page.getByRole('button', { name: 'Review voucher transfer' })).toBeEnabled();
  await page.getByRole('button', { name: 'Review voucher transfer' }).click();
  await expect(page.locator('.transaction-dialog')).toContainText('Your BTC wallet pays the BTC network fee.');
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 2 * 60_000 });
  expect((await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } })).ok()).toBe(true);
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' }))
    .toHaveCount(1, { timeout: 2 * 60_000 });
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
  await expect.poll(() => voucherCount(page), { timeout: 90_000 }).toBe(4);
  await expect.poll(() => voucherCount(receiverPage), { timeout: 90_000 }).toBe(1);
  expect(await zsatBalance(page)).toBe('80,000 ZSAT');
  expect(await zsatBalance(receiverPage)).toBe('0 ZSAT');
  await page.keyboard.press('Escape');
  await receiverPage.keyboard.press('Escape');

  const quotedVouchers: number[] = [];
  page.on('response', async (response) => {
    if (new URL(response.url()).pathname === '/relay/quote' && response.ok()) {
      const quote = await response.json() as { requiredVouchers: string };
      quotedVouchers.push(Number(quote.requiredVouchers));
    }
  });
  await page.locator('.advanced-privacy-mode summary').click();
  await page.locator('input[name="privacy-payment-mode"][value="full"]').check();
  await page.getByRole('button', { name: 'Review voucher transfer' }).click();
  await expect(page.locator('.transaction-dialog')).toContainText('The node pays the BTC network fee', {
    timeout: 2 * 60_000,
  });
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 2 * 60_000 });
  expect((await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } })).ok()).toBe(true);
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' }))
    .toHaveCount(1, { timeout: 2 * 60_000 });
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
  expect(quotedVouchers).toHaveLength(1);
  await expect.poll(() => voucherCount(page), { timeout: 90_000 }).toBe(3 - quotedVouchers[0]);
  await expect.poll(() => voucherCount(receiverPage), { timeout: 90_000 }).toBe(2);
  expect(await zsatBalance(page)).toBe('80,000 ZSAT');
  expect(await zsatBalance(receiverPage)).toBe('0 ZSAT');
  await receiverContext.close();
});
