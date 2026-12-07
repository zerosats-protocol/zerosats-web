import { expect, test } from '@playwright/test';
import { buildDerivationMessage, deriveSpendKeys } from 'zerosats-validator/consensus/browser';
import { deriveSpendKeyIdentity } from 'zerosats-validator/market-settlement-browser';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { claimAll, mineToHeight, mintShares } from './helpers/regtest-nodes-flow-helpers';
import { connectAcknowledgingBackup } from './backup-prompt';

// Signet 2026-11-20: a wallet sent a transfer and, before it confirmed, a voucher transfer and a LIST that spent the
// same notes; both were invalid on chain and cost their fees. A note spent by this page's unconfirmed transaction
// must not be offered to the next one.
test('a note spent by an unconfirmed transfer is not spent again before it confirms', async ({ page, request }) => {
  test.setTimeout(60 * 60_000);
  const sender = await createTaprootTestWallet(new Uint8Array(32).fill(41));
  const receiver = await createTaprootTestWallet(new Uint8Array(32).fill(42));
  const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
    data: { address: sender.address, outputs: [5_000_000, 300_000, 300_000] },
  });
  expect(funded.ok()).toBe(true);
  await injectTaprootTestWallet(page, sender, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  const signature = await receiver.signMessage(buildDerivationMessage({
    network: 'regtest', purpose: 'spend-key-v1',
  }));
  const keys = await deriveSpendKeys({ signature });
  const receiverIdentity = await deriveSpendKeyIdentity({
    spendSecret: keys.spendSecret, viewPk: keys.viewPk, network: 'regtest',
  });

  await page.goto('/en/transfer');
  await connectAcknowledgingBackup(page);
  await mintShares(page, 1, 20);
  const closeHeight = (await (await request.get(`${REGTEST_NODE_URL}/mint/stage`)).json()).mintCloseHeight as number;
  await mineToHeight(request, closeHeight);
  await claimAll(page);
  await page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();

  const broadcasts: string[] = [];
  page.on('response', (response) => {
    if (new URL(response.url()).pathname === '/relay/tx' && response.ok()) broadcasts.push(response.url());
  });
  const fillSemiTransfer = async (amount: string) => {
    await page.getByLabel('Recipient address').fill(receiverIdentity.address);
    await page.getByLabel('Amount').fill(amount);
    const semi = page.locator('input[name="privacy-payment-mode"][value="semi"]');
    if (!await semi.isVisible()) await page.locator('.advanced-privacy-mode summary').click();
    await semi.check();
  };
  const sendButton = page.getByRole('button', { name: 'Sign and send transfer' });

  await fillSemiTransfer('10');
  await sendButton.click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 2 * 60_000 });
  const broadcastsAfterFirst = broadcasts.length;
  expect(broadcastsAfterFirst).toBeGreaterThan(0);

  // The first transfer is still unconfirmed (no block is mined). The claim left one note, and it is now pending:
  // a second transfer must not reach the network, whether the page refuses it up front or reports a failure.
  const dismiss = page.getByRole('button', { name: 'Dismiss transaction status' });
  if (await dismiss.isVisible()) await dismiss.click();
  await fillSemiTransfer('5');
  if (await sendButton.isEnabled()) {
    await sendButton.click();
    const confirm = page.getByRole('button', { name: 'Confirm signature' });
    if (await confirm.isVisible({ timeout: 10_000 }).catch(() => false)) await confirm.click();
    await expect(page.locator('.transaction-status.failed')).toBeVisible({ timeout: 2 * 60_000 });
  }
  expect(broadcasts.length).toBe(broadcastsAfterFirst);

  // After the block, the change note of the first transfer is spendable and a transfer goes through again.
  expect((await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } })).ok()).toBe(true);
  await expect(async () => {
    if (await dismiss.isVisible()) await dismiss.click();
    await fillSemiTransfer('5');
    await sendButton.click({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Confirm signature' }).click({ timeout: 10_000 });
    await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 60_000 });
  }).toPass({ timeout: 5 * 60_000 });
  expect(broadcasts.length).toBeGreaterThan(broadcastsAfterFirst);
});
