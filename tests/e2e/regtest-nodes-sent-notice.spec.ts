import { expect, test, type Locator, type Page } from '@playwright/test';
import { mempoolTxids, mineTransactions, parentsFirst } from './helpers/regtest-chain';
import { shootNotice } from './helpers/notice-shots';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { connectAcknowledgingBackup } from './backup-prompt';

// A transaction the node took is never reported as "not sent", which would have the user pay twice: the wait goes on
// while the node is out of reach, and a wait that does end says the transaction was sent.
const CORS = { 'access-control-allow-origin': '*' };

test('a sent MINT is followed through an outage, and a wait that ends says it was sent', async ({ page, request }) => {
  test.setTimeout(20 * 60_000);
  const wallet = await createTaprootTestWallet(new Uint8Array(32).fill(71));
  const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
    data: { address: wallet.address, outputs: [5_000_000, 300_000, 5_000_000, 300_000, 5_000_000, 300_000] },
  });
  expect(funded.ok()).toBe(true);
  await injectTaprootTestWallet(page, wallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL,
    hideMempoolSpent: true });
  await page.goto('/en/transfer');
  await connectAcknowledgingBackup(page);
  await expect(page.locator('#wallet-account-panel')).toBeVisible({ timeout: 30_000 });
  const notice = page.locator('.transaction-status');
  const everything = `${REGTEST_NODE_URL}/**`;

  await test.step('the node out of reach while its block is found: the wait goes on and sees it', async () => {
    await confirmMint(page);
    await expect(notice.locator('li.current')).toHaveText('In mempool', { timeout: 60_000 });
    let refused = 0;
    await page.route(everything, (route) => {
      if (route.request().url().includes('/notes/scan')) refused += 1;
      return route.abort();
    });
    await mineTransactions(request, await parentsFirst(request, await mempoolTxids(request)));
    // Two reads of the wait, each tried three times.
    await expect.poll(() => refused, { timeout: 2 * 60_000 }).toBeGreaterThanOrEqual(6);
    await expect(notice.locator('li.current')).toHaveText('In mempool');
    await page.unroute(everything);
    // The notice of a confirmed transaction closes itself after five seconds.
    await expect(notice.locator('li.current')).toContainText('Confirmed', { timeout: 2 * 60_000 });
    await expect(notice).toHaveCount(0, { timeout: 30_000 });
  });

  await test.step('an answer that ends the wait: sent, not confirmed yet, with the transaction id', async () => {
    await confirmMint(page);
    await expect(notice.locator('li.current')).toHaveText('In mempool', { timeout: 60_000 });
    const sent = await mempoolTxids(request);
    expect(sent.length).toBeGreaterThan(0);
    const scan = `${REGTEST_NODE_URL}/notes/scan*`;
    await page.route(scan, (route) => route.fulfill({ status: 404, headers: CORS,
      json: { error: { code: 'NOT_FOUND', message: 'not found' } } }));
    await expect(notice.locator('strong')).toHaveText('Sent, not confirmed yet', { timeout: 60_000 });
    await expect(notice).toContainText('Do not send it again');
    await expect(notice).not.toContainText('was not sent');
    expect(sent).toContain(await notice.locator('.transaction-txid').getAttribute('data-txid'));
    await expectUnconfirmedOnly(notice);
    await shootNotice(page, 'SENT-NOT-CONFIRMED');
    await page.unroute(scan);
    await mineTransactions(request, await parentsFirst(request, sent));
    await page.goto('/en/transfer');
    await connectAcknowledgingBackup(page);
    await expect(page.locator('#wallet-account-panel')).toBeVisible({ timeout: 30_000 });
  });

  await test.step('no answer to the broadcast: it may have been sent', async () => {
    const relay = `${REGTEST_NODE_URL}/relay/tx`;
    await page.route(relay, (route) => route.abort());
    await confirmMint(page);
    await expect(notice.locator('strong')).toHaveText('May have been sent', { timeout: 2 * 60_000 });
    await expect(notice).toContainText('Do not send it again');
    await expectUnconfirmedOnly(notice);
    await shootNotice(page, 'MAYBE-SENT');
    await page.unroute(relay);
  });
});

// No lone "Confirmed" step, and none of the node's own words.
async function expectUnconfirmedOnly(notice: Locator) {
  await expect(notice.locator('li').last()).toHaveText('Waiting for confirmation');
  // The heading says what is known, once.
  expect(await notice.locator('li').allInnerTexts())
    .not.toContain(await notice.locator('strong').innerText());
  await expect(notice).not.toContainText(/NOT_FOUND|not found|OFFLINE|offline/);
}

async function confirmMint(page: Page) {
  await page.getByRole('link', { name: 'Mint', exact: true }).locator('visible=true').first().click();
  await page.locator('#mint-units').fill('1');
  await page.getByRole('button', { name: 'Review mint' }).click();
  await page.getByRole('button', { name: 'Sign and send the mint transaction' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
}
