import { expect, test, type Page } from '@playwright/test';
import { gotoConnected, openWallet, psbtSignCalls } from './helpers/liar-drill-setup';
import { shootNotice } from './helpers/notice-shots';
import { LIAR_NODE_URL, REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet } from './helpers/taproot-test-wallet';

// On the build with two nodes: the fee rate is taken from both (the highest), and nothing reaches
// the wallet when the two are far apart or the rate rose much since the confirmation (fee-rate-agreement.ts).
const SEED_BYTE = 66;

test('fee rates far apart, and a rate that rose after the confirmation, stop a MINT before signing', async ({
  browser, request,
}) => {
  test.setTimeout(15 * 60_000);
  const wallet = await createTaprootTestWallet(new Uint8Array(32).fill(SEED_BYTE));
  const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
    data: { address: wallet.address, outputs: [5_000_000, 300_000] },
  });
  expect(funded.ok()).toBe(true);
  const { page, context } = await openWallet(browser, SEED_BYTE);
  const rates = new Map([[REGTEST_NODE_URL, 2], [LIAR_NODE_URL, 5]]);
  for (const url of rates.keys()) {
    await page.route(`${url}/fees`, (route) => {
      const target = { feeRateSatPerVb: rates.get(url), estimated: true };
      return route.fulfill({ json: { targets: { 1: target, 3: target, 6: target } },
        headers: { 'access-control-allow-origin': '*' } });
    });
  }
  await gotoConnected(page, '/en/transfer');

  await test.step('the nodes far apart: refused', async () => {
    await openMintConfirmation(page);
    rates.set(LIAR_NODE_URL, 1_000);
    await page.getByRole('button', { name: 'Confirm signature' }).click();
    await expectRefused(page, 'FEE_RATES_DISAGREE', '2 and 1000 sat/vB');
    rates.set(LIAR_NODE_URL, 5);
  });

  await test.step('both rose after the confirmation: refused, then signed at the new fee', async () => {
    await openMintConfirmation(page);
    rates.set(REGTEST_NODE_URL, 20).set(LIAR_NODE_URL, 21);
    await page.getByRole('button', { name: 'Confirm signature' }).click();
    await expectRefused(page, 'NETWORK_FEE_CHANGED', 'to 21 sat/vB');
    await openMintConfirmation(page);
    await page.getByRole('button', { name: 'Confirm signature' }).click();
    await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 60_000 });
    expect(await psbtSignCalls(page)).toBeGreaterThan(0);
  });
  await context.close();
});

// The confirmation is opened with the fee of the snapshot, which is read again every 15 s. After a refusal the page is
// still at the reviewed mint, so there is nothing to review again.
async function openMintConfirmation(page: Page) {
  await page.getByRole('link', { name: 'Mint', exact: true }).locator('visible=true').first().click();
  await page.locator('#mint-units').fill('1');
  await page.waitForTimeout(20_000);
  const send = page.getByRole('button', { name: 'Sign and send the mint transaction' });
  if (!await send.isVisible()) await page.getByRole('button', { name: 'Review mint' }).click();
  await send.click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

async function expectRefused(page: Page, code: string, text: string) {
  const notice = page.locator('.transaction-status');
  await expect(notice.locator('.transaction-reason-code')).toHaveText(code, { timeout: 2 * 60_000 });
  await expect(notice).toContainText(text);
  await expect(notice.locator('li')).toHaveText(['Sign and send: not completed']);
  expect(await psbtSignCalls(page)).toBe(0);
  await shootNotice(page, code);
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
}
