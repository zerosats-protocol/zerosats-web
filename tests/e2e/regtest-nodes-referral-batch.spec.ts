import { expect, test } from '@playwright/test';
import { bitcoinAddressToScriptHex } from 'zerosats-validator/consensus/browser';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { REGTEST_STAKE_SELLER_SEED } from '../fixtures/regtest-stake-wallet-seeds';
import { confirmAndMine, claimAll, mineToHeight, mintShares } from './helpers/regtest-nodes-flow-helpers';
import { connectAcknowledgingBackup } from './backup-prompt';

// A wallet that minted three times has three referral identities. Its main identity registers a payout address
// first; the panel then offers to register the other two to the same address in one signing step.
const MINTS = 3;

type ReferrerRow = [string, { payoutScriptHex?: string; eligible?: boolean }];

async function referrers(request: import('@playwright/test').APIRequestContext) {
  const view = await (await request.get(`${REGTEST_NODE_URL}/status-view`)).json();
  return view.referrers as ReferrerRow[];
}

test('the panel registers the wallet\'s other referral identities to the main identity\'s payout address', async (
  { browser, request },
) => {
  test.setTimeout(45 * 60_000);
  const wallet = await createTaprootTestWallet(REGTEST_STAKE_SELLER_SEED);
  const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
    data: { address: wallet.address, outputs: [20_000_000, 300_000] },
  });
  expect(funded.ok()).toBe(true);
  const context = await browser.newContext();
  const page = await context.newPage();
  await injectTaprootTestWallet(page, wallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  await page.goto('/en/transfer');
  await connectAcknowledgingBackup(page);
  await mintShares(page, MINTS, 1);
  const closeHeight = (await (await request.get(`${REGTEST_NODE_URL}/mint/stage`)).json()).mintCloseHeight as number;
  await mineToHeight(request, closeHeight);
  await claimAll(page);
  const script = bitcoinAddressToScriptHex(wallet.address, 'regtest');
  await expect.poll(async () => (await referrers(request)).filter(([, row]) => row.eligible).length,
    { timeout: 120_000 }).toBeGreaterThanOrEqual(MINTS);

  // The main identity registers the wallet's address alone (the "register all" box stays unticked).
  await page.locator('footer').getByRole('button', { name: /Referral/ }).click();
  const payoutPanel = page.locator('.referral-payout .wallet-referrer-payout');
  const registerMain = payoutPanel.getByRole('button', { name: 'Register payout address to enable referrals' });
  await expect(registerMain).toBeVisible({ timeout: 120_000 });
  await expect(payoutPanel.getByLabel('Also register all 3 of my referral identities')).not.toBeChecked();
  await registerMain.click();
  await confirmAndMine(page, request);
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
  await expect.poll(async () => (await referrers(request)).filter(([, row]) => row.payoutScriptHex === script).length,
    { timeout: 120_000 }).toBe(1);

  // The other two identities have no address yet: one button registers them to the current address.
  await expect(payoutPanel.getByText('2 more of my referral identities have no payout address yet.'))
    .toBeVisible({ timeout: 120_000 });
  await expect(payoutPanel.getByText('These referral codes come from this wallet\'s mints or qualifying market buys. '
    + 'Registering them to the same payout address publicly links their earnings to that address.'))
    .toBeVisible();
  await payoutPanel.getByRole('button', { name: 'Register them to the current payout address' }).click();
  await expect(page.locator('.transaction-dialog')).toContainText('Referral identities registered');
  await expect(page.locator('.transaction-dialog')).toContainText('2');
  await confirmAndMine(page, request);
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
  await expect.poll(async () => (await referrers(request)).filter(([, row]) => row.payoutScriptHex === script).length,
    { timeout: 120_000 }).toBe(MINTS);
  // Everything is registered now: the offer is gone.
  await expect(payoutPanel.getByText(/more of my referral identities have no payout address yet/)).toHaveCount(0);
  await context.close();
});
